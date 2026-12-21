alter table commercial.public_roster add column retired boolean not null default false;

-- Retain IDs for historical forms, exclude departures from the current roster and sync counter.
CREATE OR REPLACE FUNCTION public.pdr_commercial_public(p_unit text, p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        from commercial.public_roster m where m.unit = p_unit and not m.retired), '[]'),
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
end $function$
;

CREATE OR REPLACE FUNCTION public.pdr_commercial_changes(p_unit text, p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select jsonb_build_object('revision',coalesce((select revision from commercial.public_workspaces where unit=p_unit and key_hash=sha256(convert_to(p_token,'UTF8'))),0),
 'roster',coalesce((select sum(generation) from commercial.public_roster where unit=p_unit and not retired),0))
$function$
;

CREATE OR REPLACE FUNCTION public.pdr_shared_member(p_unit text, p_token text, p_data jsonb, p_member uuid, p_generation integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare original commercial.public_roster; member jsonb; boss uuid; result jsonb; display_status text;
begin
 perform pg_advisory_xact_lock(hashtext('commercial.shared.roster'),hashtext(p_unit));
 select * into original from commercial.public_roster where id=p_member;
 if found and (original.retired or original.unit<>p_unit or original.generation<>p_generation) then return '{"conflict":true}'; end if;
 if original.id is null and p_generation<>-1 then return '{"conflict":true}'; end if;
 select r into strict member from jsonb_array_elements(p_data->'state'->'roster') r where r->>'id'=p_member::text;
 boss:=nullif(member->>'parent','')::uuid;
 if p_generation is null or length(trim(member->>'name')) not between 2 and 140
 or coalesce(member->>'status','') not in ('Activo','Inactivo','Licencia','Curso','Vacaciones','Finiquitado')
 or (original.id is not null and (original.parent is null)<>(boss is null))
 or (boss is not null and not exists(select from commercial.public_roster where id=boss and unit=p_unit and parent is null and not retired))
 then raise exception 'Integrante o coordinador inválido'; end if;
 if member->>'status'='Finiquitado' and exists(select from commercial.public_roster where parent=p_member and not retired) then
   raise exception 'Reasigna o retira primero a los ejecutivos de esta coordinación.';
 end if;
 result:=public.pdr_commercial_public(p_unit,'save',p_token,p_data);
 if result ? 'conflict' then return result; end if;
 display_status:=case when member->>'status' in ('Licencia','Curso') then member->>'status' end;
 insert into commercial.public_roster as b(unit,id,name,parent,available,effective,generation,public_status,retired)
 values(p_unit,p_member,trim(member->>'name'),boss,member->>'status'='Activo',(member->>'effective')::date,1,display_status,member->>'status'='Finiquitado')
 on conflict(id) do update set name=excluded.name,parent=excluded.parent,available=excluded.available,
 effective=excluded.effective,generation=b.generation+1,public_status=excluded.public_status,retired=excluded.retired;
 return result;
end $function$
;
