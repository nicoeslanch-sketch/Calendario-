-- Publish only names and assignments. Public IDs are independent of staff identifiers.
create table commercial.public_roster (
  unit text not null references commercial.units,
  id uuid primary key,
  name text not null,
  parent uuid references commercial.public_roster(id),
  effective date not null
);

with staff as materialized (
  select m.unit, m.id as staff_id, gen_random_uuid() as id, m.name, m.parent
  from commercial.units u
  cross join lateral commercial.roster(u.id, (now() at time zone 'America/Santiago')::date) m
  where m.status <> 'Inactivo'
)
insert into commercial.public_roster(unit, id, name, parent, effective)
select s.unit, s.id, regexp_replace(s.name, '[[:space:]]*[(][0-9]{1,2}/[0-9]{1,2}/[0-9]{4}[)][[:space:]]*$', ''),
  coordinator.id, (now() at time zone 'America/Santiago')::date
from staff s
left join staff coordinator on coordinator.unit = s.unit and coordinator.staff_id = s.parent
where s.parent is null or coordinator.id is not null;

create table commercial.public_workspaces (
  unit text not null references commercial.units,
  key_hash bytea not null,
  revision bigint not null,
  state jsonb not null,
  primary key (unit, key_hash)
);

create table commercial.public_form_links (
  key_hash bytea primary key,
  unit text not null,
  workspace_hash bytea not null,
  week uuid not null,
  form uuid not null,
  unique (unit, workspace_hash, form),
  foreign key (unit, workspace_hash) references commercial.public_workspaces on delete cascade
);

alter table commercial.public_roster enable row level security;
alter table commercial.public_workspaces enable row level security;
alter table commercial.public_form_links enable row level security;
revoke all on commercial.public_roster, commercial.public_workspaces, commercial.public_form_links from public, anon, authenticated;

create function public.pdr_commercial_public(p_unit text, p_action text, p_token text, p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  workspace_key bytea;
  expected bigint;
  saved bigint;
  next_state jsonb;
  ticket jsonb;
  week_id uuid;
  form_id uuid;
begin
  if not exists(select from commercial.units where id = p_unit) then
    raise exception 'Unidad no disponible';
  end if;
  if p_action = 'roster' then
    return jsonb_build_object(
      'roster', coalesce((select jsonb_agg((to_jsonb(m) - 'unit') || '{"status":"Activo"}'::jsonb order by m.name)
        from commercial.public_roster m where m.unit = p_unit), '[]'),
      'catalog', coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from commercial.sources s), '[]')
    );
  end if;
  if coalesce(p_token, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'Enlace de trabajo inválido';
  end if;
  workspace_key := sha256(convert_to(p_token, 'UTF8'));
  if p_action = 'load' then
    return coalesce((select jsonb_build_object('state', w.state, 'revision', w.revision)
      from commercial.public_workspaces w where w.unit = p_unit and w.key_hash = workspace_key),
      '{"state":null,"revision":0}'::jsonb);
  end if;
  if p_action is distinct from 'save' or p_data is null or octet_length(p_data::text) > 6000000 then
    raise exception 'Acción o tamaño de guardado inválido';
  end if;
  next_state := p_data->'state';
  expected := (p_data->>'revision')::bigint;
  if expected is null or expected < 0 or jsonb_typeof(next_state->'roster') is distinct from 'array'
    or jsonb_typeof(next_state->'meetings') is distinct from 'array'
    or jsonb_typeof(next_state->'weeks') is distinct from 'array'
    or jsonb_typeof(next_state->'history') is distinct from 'object'
    or jsonb_typeof(next_state->'goals') is distinct from 'object' then
    raise exception 'Datos de trabajo inválidos';
  end if;
  if expected = 0 then
    insert into commercial.public_workspaces as w(unit, key_hash, revision, state)
      values (p_unit, workspace_key, 1, next_state)
      on conflict do nothing returning w.revision into saved;
  else
    update commercial.public_workspaces w set revision = w.revision + 1, state = next_state
      where w.unit = p_unit and w.key_hash = workspace_key and w.revision = expected
      returning w.revision into saved;
  end if;
  if saved is null then return '{"conflict":true}'::jsonb; end if;

  ticket := p_data->'link';
  if ticket is not null and ticket <> 'null'::jsonb then
    week_id := (ticket->>'week')::uuid;
    form_id := (ticket->>'form')::uuid;
    if coalesce(ticket->>'token', '') !~ '^[a-f0-9]{64}$' or not exists (
      select from jsonb_array_elements(next_state->'weeks') w
      cross join lateral jsonb_array_elements(w->'forms') f
      where w->>'id' = week_id::text and w->>'closed' = 'false' and f->>'id' = form_id::text
        and (f->>'expires')::timestamptz > clock_timestamp()
    ) then raise exception 'Enlace de formulario inválido'; end if;
    insert into commercial.public_form_links(key_hash, unit, workspace_hash, week, form)
      values (sha256(convert_to(ticket->>'token', 'UTF8')), p_unit, workspace_key, week_id, form_id)
      on conflict (unit, workspace_hash, form) do update set key_hash = excluded.key_hash, week = excluded.week;
  end if;
  return jsonb_build_object('revision', saved);
end $$;

create function public.pdr_commercial_public_form(p_token text, p_action text default 'read', p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  form_key bytea;
  link commercial.public_form_links;
  contents jsonb;
  week_data jsonb;
  form_data jsonb;
  week commercial.weeks;
  form commercial.forms;
  week_index bigint;
  form_index bigint;
  next_status text;
begin
  if coalesce(p_token, '') !~ '^[a-f0-9]{64}$' or p_data is null or octet_length(p_data::text) > 2000000 then
    raise exception 'Enlace o datos inválidos';
  end if;
  form_key := sha256(convert_to(p_token, 'UTF8'));
  select * into link from commercial.public_form_links where key_hash = form_key;
  if not found then raise exception 'Enlace vencido o revocado'; end if;
  select w.state into contents from commercial.public_workspaces w
    where w.unit = link.unit and w.key_hash = link.workspace_hash for update;
  -- Recheck after taking the workspace lock to serialize against revocation or replacement.
  if not found or not exists(select from commercial.public_form_links where key_hash = form_key) then
    raise exception 'Enlace vencido o revocado';
  end if;
  select v.ordinality - 1, v.value into week_index, week_data
    from jsonb_array_elements(contents->'weeks') with ordinality v where v.value->>'id' = link.week::text;
  week := jsonb_populate_record(null::commercial.weeks, week_data);
  if not found or week.closed is distinct from false then raise exception 'Enlace vencido o revocado'; end if;
  select v.ordinality - 1, v.value into form_index, form_data
    from jsonb_array_elements(week_data->'forms') with ordinality v
    where v.value->>'id' = link.form::text;
  form := jsonb_populate_record(null::commercial.forms, form_data);
  if not found or form.expires is null or form.expires <= clock_timestamp() then
    raise exception 'Enlace vencido o revocado';
  end if;
  if p_action in ('draft', 'submit') then
    if p_action = 'submit' and form.state = 'Recibido' and form.reported = p_data->'rows' then
      return jsonb_build_object('version', form.version, 'state', form.state);
    end if;
    if form.state not in ('Enlace generado', 'En edición', 'Devuelto')
      or form.version is distinct from (p_data->>'version')::integer then
      raise exception 'El formulario cambió. Vuelve a abrirlo antes de editar';
    end if;
    perform commercial.check_rows(p_data->'rows', form, week, p_action = 'submit');
    next_status := case when p_action = 'submit' then 'Recibido' else 'En edición' end;
    form.reported := p_data->'rows';
    form.state := next_status;
    form.version := form.version + 1;
    contents := jsonb_set(contents, array['weeks', week_index::text, 'forms', form_index::text],
      form_data || jsonb_build_object('reported', form.reported, 'state', form.state, 'version', form.version), false);
    if octet_length(contents::text) > 5900000 then raise exception 'El espacio alcanzó el límite de almacenamiento'; end if;
    update commercial.public_workspaces w set state = contents, revision = w.revision + 1
      where w.unit = link.unit and w.key_hash = link.workspace_hash;
  elsif p_action is distinct from 'read' then raise exception 'Acción inválida';
  end if;
  return jsonb_build_object('name', form.name, 'unit', link.unit, 'start_date', week.start_date,
    'end_date', week.end_date, 'catalog', week.catalog, 'roster', form.roster, 'rows', form.reported,
    'state', form.state, 'version', form.version, 'reason', form.reason);
end $$;

revoke all on function public.pdr_commercial_public(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.pdr_commercial_public_form(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.pdr_commercial_public(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.pdr_commercial_public_form(text, text, jsonb) to anon, authenticated;
