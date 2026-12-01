alter table commercial.forms add column projection jsonb not null default '{}'::jsonb;

alter function public.pdr_commercial(text,text,jsonb) set schema commercial;
revoke all on function commercial.pdr_commercial(text,text,jsonb) from public,anon,authenticated;

create function public.pdr_commercial(p_unit text,p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare entry jsonb; week_id uuid; f commercial.forms; change jsonb; k text; value text; patch jsonb;
  summaries jsonb; minute_id uuid; task jsonb;
begin
 if p_action='report_index' then
   perform commercial.pdr_commercial(p_unit,'load','{}');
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
            sum(coalesce((form_data.payload->'projection'->>'ufReal')::numeric,entries.uf)) uf
     from jsonb_array_elements(coalesce(h.snapshot->'forms',(
       select jsonb_agg(jsonb_build_object('projection',x.projection,'approved',x.approved))
       from commercial.forms x where x.week=w.id
     ),'[]')) form_data(payload)
     left join lateral (
       select sum(nullif(item->>'real','')::numeric) interviews,sum(nullif(item->>'ufReal','')::numeric) uf
       from jsonb_array_elements(
         case when jsonb_typeof(form_data.payload->'approved')='array'
           then form_data.payload->'approved' else '[]' end
       ) item
     ) entries on true
   ) summary on true
   where w.unit=p_unit;
   return summaries;
 end if;
 if p_action='minute' and jsonb_typeof(p_data->'tasks')='array' then
   if jsonb_array_length(p_data->'tasks')>50 then raise exception 'Demasiados compromisos para una minuta'; end if;
   perform commercial.pdr_commercial(p_unit,'minute',p_data-'tasks');
   -- The existing minute action writes the new ID to audit while holding the unit lock.
   select record_id into strict minute_id from commercial.audit
     where actor=auth.uid() and unit=p_unit and action='minute' order by id desc limit 1;
   for task in select item from jsonb_array_elements(p_data->'tasks') item loop
     perform commercial.pdr_commercial(p_unit,'task',task||jsonb_build_object('week',p_data->>'week','minute',minute_id));
   end loop;
   return jsonb_build_object('id',minute_id);
 end if;
 if p_action is distinct from 'projection' then
   return commercial.pdr_commercial(p_unit,p_action,p_data);
 end if;

 week_id:=(p_data->>'week')::uuid;
 -- The existing week action checks identity, unit membership and takes the unit lock.
 perform commercial.pdr_commercial(p_unit,'week',jsonb_build_object('week',week_id));
 if exists(select from commercial.weeks where id=week_id and closed) then
   raise exception 'La semana está cerrada';
 end if;
 if jsonb_typeof(p_data->'changes') is distinct from 'array' or
   jsonb_array_length(p_data->'changes') not between 1 and 2500 or
   length(p_data::text)>500000 then
   raise exception 'Cambios de proyección inválidos';
 end if;
 for entry in select x from jsonb_array_elements(p_data->'changes') x loop
   select * into f from commercial.forms where id=(entry->>'id')::uuid and week=week_id;
   if not found or f.version is distinct from (entry->>'version')::int then
     raise exception 'La proyección cambió. Actualiza la semana antes de guardar';
   end if;
   if jsonb_typeof(entry->'cells') is distinct from 'object' then
     raise exception 'Detalle de proyección inválido';
   end if;
   patch:=f.projection;
   for k,change in select item.key,item.value from jsonb_each(entry->'cells') item loop
     if k not in ('ufPlan','ufReal','smad') and k !~ '^(PORTEO|REFERIDO|REMOTO|BASE MARC|TURNO|MALL|FYCE):(p|r)$' then
       raise exception 'Columna de proyección inválida';
     end if;
     value:=change #>> '{}';
     if value is null or value='' then
       patch:=patch-k;
     elsif value ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' then
       patch:=jsonb_set(patch,array[k],to_jsonb(value::numeric));
     else
       raise exception 'Los valores deben ser positivos, con hasta dos decimales';
     end if;
   end loop;
   if patch is distinct from f.projection then
     update commercial.forms set projection=patch,version=version+1 where id=f.id;
     insert into commercial.audit(unit,actor,action,record_id,before_value,after_value)
       values(p_unit,auth.uid(),'projection',f.id,f.projection,patch);
   end if;
 end loop;
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.pdr_commercial(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.pdr_commercial(text,text,jsonb) to authenticated;
