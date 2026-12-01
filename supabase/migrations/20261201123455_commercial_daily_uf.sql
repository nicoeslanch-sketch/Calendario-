create function commercial.weekly_uf(form_data jsonb) returns numeric
language sql immutable set search_path='' as $$
  select coalesce((form_data->'projection'->>'ufReal')::numeric, (
    select sum(amount) from (
      select nullif(item->>'ufReal','')::numeric amount
      from jsonb_array_elements(case when jsonb_typeof(form_data->'approved')='array'
        then form_data->'approved' else '[]' end) item
      where not coalesce((form_data->'projection') ? ('ufDay:'||coalesce(item->>'day','')),false)
      union all
      select value::numeric
        from jsonb_each_text(coalesce(form_data->'projection','{}'))
        where key like 'ufDay:%'
    ) amounts
  ))
$$;
revoke all on function commercial.weekly_uf(jsonb) from public,anon,authenticated;

-- Additive endpoint for coordinated daily tracking and summaries.
-- The original commercial RPC keeps its name, signature, body and permissions.
create function public.pdr_commercial_uf(p_unit text,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  entry jsonb; week_id uuid; form_record commercial.forms;
  summaries jsonb; week_start date; week_end date; uf_date date;
  cell_key text; cell_value text; projection_patch jsonb;
  ordinary_cells jsonb; daily_cells jsonb;
begin
 if p_action='report_index' then
   perform public.pdr_commercial(p_unit,'load','{}');
   select coalesce(jsonb_agg(jsonb_build_object(
     'id',w.id,'interviews',summary.interviews,'ufReal',summary.uf,
     'closeDate',h.close_date
   ) order by w.start_date desc),'[]') into summaries
   from commercial.weeks w
   left join lateral (
     select snapshot,close_date from commercial.history
     where week=w.id and w.closed order by revision desc limit 1
   ) h on true
   left join lateral (
     select sum(entries.interviews) interviews,
            sum(commercial.weekly_uf(form_data.payload)) uf
     from jsonb_array_elements(coalesce(h.snapshot->'forms',(
       select jsonb_agg(jsonb_build_object('projection',x.projection,'approved',x.approved))
       from commercial.forms x where x.week=w.id
     ),'[]')) form_data(payload)
     left join lateral (
       select sum(nullif(item->>'real','')::numeric) interviews
       from jsonb_array_elements(
         case when jsonb_typeof(form_data.payload->'approved')='array'
           then form_data.payload->'approved' else '[]' end
       ) item
     ) entries on true
   ) summary on true
   where w.unit=p_unit;
   return summaries;
 end if;

 if p_action is distinct from 'save' then raise exception 'Acción de UF inválida'; end if;
 week_id:=(p_data->>'week')::uuid;
 -- The original week action checks identity, membership and holds the unit lock.
 perform public.pdr_commercial(p_unit,'week',jsonb_build_object('week',week_id));
 select start_date,end_date into week_start,week_end from commercial.weeks where id=week_id and not closed;
 if not found then raise exception 'La semana está cerrada'; end if;
 if jsonb_typeof(p_data->'changes') is distinct from 'array' or
   jsonb_array_length(p_data->'changes') not between 1 and 2500 or
   length(p_data::text)>500000 then
   raise exception 'Cambios de proyección inválidos';
 end if;
 for entry in select item from jsonb_array_elements(p_data->'changes') item loop
   select * into form_record from commercial.forms where id=(entry->>'id')::uuid and week=week_id;
   if not found or form_record.version is distinct from (entry->>'version')::int then
     raise exception 'La proyección cambió. Actualiza la semana antes de guardar';
   end if;
   if jsonb_typeof(entry->'cells') is distinct from 'object' then
     raise exception 'Detalle de proyección inválido';
   end if;
   select coalesce(jsonb_object_agg(key,value) filter (where key not like 'ufDay:%'),'{}'),
          coalesce(jsonb_object_agg(key,value) filter (where key like 'ufDay:%'),'{}')
     into ordinary_cells,daily_cells from jsonb_each(entry->'cells');
   if ordinary_cells<>'{}' then
     perform public.pdr_commercial(p_unit,'projection',jsonb_build_object('week',week_id,'changes',
       jsonb_build_array(jsonb_build_object('id',form_record.id,'version',form_record.version,'cells',ordinary_cells))));
     select * into strict form_record from commercial.forms where id=form_record.id;
   end if;
   projection_patch:=form_record.projection;
   for cell_key,cell_value in select key,value from jsonb_each_text(daily_cells) loop
     if cell_key !~ '^ufDay:[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Fecha de UF inválida'; end if;
     uf_date:=substring(cell_key from 7)::date;
     if uf_date not between week_start and week_end then raise exception 'El día debe estar dentro de la semana'; end if;
     if cell_value is null or cell_value='' then
       projection_patch:=projection_patch-cell_key;
     elsif cell_value ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' then
       projection_patch:=jsonb_set(projection_patch,array[cell_key],to_jsonb(cell_value::numeric));
     else
       raise exception 'Los valores deben ser positivos, con hasta dos decimales';
     end if;
   end loop;
   if projection_patch is distinct from form_record.projection then
     update commercial.forms set projection=projection_patch,version=version+1 where id=form_record.id;
     insert into commercial.audit(unit,actor,action,record_id,before_value,after_value)
       values(p_unit,auth.uid(),'daily_uf',form_record.id,form_record.projection,projection_patch);
   end if;
 end loop;
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.pdr_commercial_uf(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.pdr_commercial_uf(text,text,jsonb) to authenticated;
