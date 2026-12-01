create table commercial.coordinator_goals (
  unit text not null references commercial.units(id),
  coordinator uuid not null,
  goal_month date not null check (extract(day from goal_month)=1),
  target numeric(11,2) check (target>=0),
  version integer not null default 1,
  primary key(unit,coordinator,goal_month)
);
alter table commercial.coordinator_goals enable row level security;
revoke all on commercial.coordinator_goals from public,anon,authenticated;

create function commercial.month_coordinators(p_unit text, month_start date, month_end date)
returns table(coordinator uuid, name text) language sql stable set search_path='' as $$
  select distinct on (m.id) m.id,m.name
  from (
    select id,name,effective from commercial.roster(p_unit,month_start)
        where parent is null and status<>'Inactivo'
    union all
    select id,name,effective from commercial.members
        where unit=p_unit and parent is null and status<>'Inactivo'
          and effective>month_start and effective<month_end
  ) m
  order by m.id,m.effective desc
$$;
revoke all on function commercial.month_coordinators(text,date,date) from public,anon,authenticated;

create function public.pdr_commercial_goals(p_unit text,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  month_start date;
  month_end date;
  coordinator_id uuid;
  goal_value numeric(11,2);
  saved_version integer;
  expected_version integer;
  result jsonb;
begin
  perform public.pdr_commercial(p_unit,'load','{}');
  if coalesce(p_data->>'month','') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Selecciona un mes válido.';
  end if;
  month_start:=((p_data->>'month')||'-01')::date;
  month_end:=(month_start+interval '1 month')::date;
  if p_action='save' then
    coordinator_id:=(p_data->>'coordinator')::uuid;
    if not exists(select from commercial.month_coordinators(p_unit,month_start,month_end) c
                  where c.coordinator=coordinator_id) then
      raise exception 'Coordinador no disponible en esa unidad y mes.';
    end if;
    if coalesce(p_data->>'target','')<>'' then
      if p_data->>'target' !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' then
        raise exception 'Ingresa una meta válida en UF, con hasta dos decimales.';
      end if;
      goal_value:=(p_data->>'target')::numeric;
    end if;
    expected_version:=(p_data->>'version')::integer;
    select g.version into saved_version from commercial.coordinator_goals g
      where g.unit=p_unit and g.coordinator=coordinator_id and g.goal_month=month_start;
    if coalesce(saved_version,0) is distinct from expected_version then
      raise exception 'La meta cambió. Actualiza el mes antes de volver a guardar.';
    end if;
    insert into commercial.coordinator_goals as g(unit,coordinator,goal_month,target)
      values(p_unit,coordinator_id,month_start,goal_value)
      on conflict(unit,coordinator,goal_month) do update set target=excluded.target,version=g.version+1;
    insert into commercial.audit(unit,actor,action,record_id,after_value)
      values(p_unit,auth.uid(),'monthly_goal',coordinator_id,
        jsonb_build_object('month',month_start,'target',goal_value));
    return jsonb_build_object('saved',true);
  end if;
  if p_action is distinct from 'load' then raise exception 'Acción de metas inválida.'; end if;

  with form_data as (
    select (f.value->>'coordinator')::uuid coordinator,f.value payload
    from commercial.weeks w
    left join lateral (
      select snapshot from commercial.history where week=w.id and w.closed order by revision desc limit 1
    ) h on true
    cross join lateral jsonb_array_elements(coalesce(h.snapshot->'forms',(
      select jsonb_agg(jsonb_build_object('coordinator',f.coordinator,'approved',f.approved,'projection',f.projection))
      from commercial.forms f where f.week=w.id
    ),'[]')) f
    where w.unit=p_unit and w.start_date<month_end and w.end_date>=month_start
  ), dated_uf as (
    select f.coordinator, item->>'day' as sale_date, nullif(item->>'ufReal','')::numeric uf
      from form_data f
      cross join lateral jsonb_array_elements(case when jsonb_typeof(f.payload->'approved')='array'
        then f.payload->'approved' else '[]' end) item
      where not coalesce((f.payload->'projection') ? ('ufDay:'||coalesce(item->>'day','')),false)
    union all
    select f.coordinator,substring(item.key from 7),item.value::numeric
      from form_data f
      cross join lateral jsonb_each_text(coalesce(f.payload->'projection','{}')) item
      where item.key like 'ufDay:%'
  ), actuals as (
    select coordinator,sum(uf) uf from dated_uf
      where sale_date>=month_start::text and sale_date<month_end::text group by coordinator
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',c.coordinator,'name',c.name,
    'target',g.target,'version',coalesce(g.version,0),'actual',coalesce(a.uf,0)) order by c.name),'[]')
  into result
  from commercial.month_coordinators(p_unit,month_start,month_end) c
  left join commercial.coordinator_goals g on g.unit=p_unit and g.coordinator=c.coordinator and g.goal_month=month_start
  left join actuals a on a.coordinator=c.coordinator;
  return result;
end $$;
revoke all on function public.pdr_commercial_goals(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.pdr_commercial_goals(text,text,jsonb) to authenticated;
