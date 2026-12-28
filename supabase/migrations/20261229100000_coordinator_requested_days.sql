create or replace function public.pdr_commercial_public_form(p_token text, p_action text default 'read', p_data jsonb default '{}')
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
    -- Old links use the date range of the week. Restricted links accept only the requested days.
    if jsonb_typeof(form_data->'requestedDays') = 'array' and jsonb_typeof(p_data->'rows') = 'array'
      and exists (
        select 1 from jsonb_array_elements(p_data->'rows') row_data
        where (nullif(row_data->>'day','') is not null or p_action='submit')
          and not ((form_data->'requestedDays') ? coalesce(row_data->>'day',''))
      ) then raise exception 'Elige una de las fechas solicitadas por tu jefe'; end if;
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
    'state', form.state, 'version', form.version, 'reason', form.reason,
    'requestedDays', form_data->'requestedDays');
end $$;
