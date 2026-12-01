-- Commercial records are isolated from the legacy profile/session system.
create schema commercial;
revoke all on schema commercial from public, anon, authenticated;
create table commercial.units (id text primary key);
insert into commercial.units values ('PIONEROS'),('MATRIX'),('OLIMPO');
create table commercial.access (
  user_id uuid references auth.users on delete cascade,
  scope text not null check (scope in ('GLOBAL','PIONEROS','MATRIX','OLIMPO')),
  primary key(user_id,scope)
);
-- Invitations are inserted privately by the operator and consumed once.
create table commercial.invites (
  email_hash bytea not null, scope text not null check(scope in ('GLOBAL','PIONEROS','MATRIX','OLIMPO')),
  primary key(email_hash,scope)
);
create table commercial.members (
  unit text not null references commercial.units, id uuid not null,
  effective date not null, name text not null check(length(trim(name)) between 2 and 140),
  parent uuid, status text not null check(status in ('Activo','Licencia','Curso','Vacaciones','Inactivo')),
  primary key(unit,id,effective), check(parent is distinct from id)
);
create table commercial.sources (
  name text primary key, grouping text check(grouping in ('PORTEO','REFERIDO','REMOTO','BASE MARC','TURNO','MALL','FYCE'))
);
insert into commercial.sources(name) values ('REFERIDO'),('PV'),('ID'),('P100'),('PORTEO'),('TURNO'),('PLAZA NORTE'),('FYCE'),('ECOMMERCE'),('REF/VENDEDOR'),('PUNTO TVN');
create table commercial.weeks (
  id uuid primary key default gen_random_uuid(), unit text not null references commercial.units,
  start_date date not null, end_date date not null, period text not null, target numeric(14,2) check(target>=0),
  closed boolean not null default false, catalog jsonb not null, unique(unit,start_date),
  check (end_date between start_date and start_date+90)
);
create table commercial.forms (
  id uuid primary key default gen_random_uuid(), week uuid not null references commercial.weeks,
  coordinator uuid not null, name text not null, roster jsonb not null,
  digest bytea unique, expires timestamptz, state text not null default 'No generado',
  reported jsonb not null default '[]', approved jsonb, reason text, version int not null default 0,
  unique(week,coordinator)
);
create table commercial.events (
  id uuid primary key default gen_random_uuid(), unit text not null references commercial.units,
  day date not null, title text not null check(length(trim(title)) between 2 and 180),
  kind text not null check(kind in ('Entrevista','Reunión','Actividad')), begins time not null, ends time not null check(ends>begins),
  coordinator uuid, goal text, notes text, status text not null check(status in ('Programada','Realizada','Pendiente','Reprogramada','Cancelada'))
);
create index commercial_events_unit_day on commercial.events(unit,day);
create table commercial.minutes (
  id uuid primary key default gen_random_uuid(), week uuid not null references commercial.weeks,
  event uuid references commercial.events, day date not null, title text not null check(length(trim(title)) between 2 and 180),
  participants text, goals text, topics text, agreements text not null check(length(trim(agreements))>0), notes text
);
create index commercial_minutes_week on commercial.minutes(week);
create table commercial.tasks (
  id uuid primary key default gen_random_uuid(), minute uuid not null references commercial.minutes,
  coordinator uuid not null, title text not null check(length(trim(title)) between 2 and 500),
  due date not null, priority text not null check(priority in ('Baja','Media','Alta','Urgente')),
  status text not null default 'Pendiente' check(status in ('Pendiente','En progreso','Completado','Cancelado')), notes text
);
create index commercial_tasks_minute on commercial.tasks(minute);
create table commercial.history (
  week uuid not null references commercial.weeks, revision integer not null, snapshot jsonb not null,
  actor uuid not null, closed_at timestamptz not null default now(), close_date date not null, reason text,
  primary key(week,revision)
);
create table commercial.audit (
  id bigint generated always as identity primary key, unit text, actor uuid, action text not null,
  record_id uuid, happened_at timestamptz not null default now(), before_value jsonb, after_value jsonb
);
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='commercial' loop
    execute format('alter table commercial.%I enable row level security',t);
  end loop;
end $$;
create function commercial.roster(u text,d date) returns setof commercial.members language sql stable
set search_path='' as $$
 select distinct on (m.id) m.* from commercial.members m where m.unit=u and m.effective<=d order by m.id,m.effective desc
$$;
create function commercial.week_data(w uuid) returns jsonb language sql stable set search_path='' as $$
 select to_jsonb(s) || jsonb_build_object(
 'forms',coalesce((select jsonb_agg((to_jsonb(f)-'digest') order by name) from commercial.forms f where f.week=w),'[]'),
 'minutes',coalesce((select jsonb_agg(to_jsonb(m) order by day) from commercial.minutes m where m.week=w),'[]'),
 'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by due) from commercial.tasks t join commercial.minutes m on m.id=t.minute where m.week=w),'[]'),
 'events',coalesce((select jsonb_agg(to_jsonb(e) order by day,begins) from commercial.events e where e.unit=s.unit and e.day between s.start_date and s.end_date),'[]')
 ) from commercial.weeks s where s.id=w
$$;
create function commercial.check_rows(rows_in jsonb,f commercial.forms,w commercial.weeks,complete boolean)
returns void language plpgsql set search_path='' as $$
declare r jsonb; k text; v numeric;
begin
 if jsonb_typeof(rows_in) is distinct from 'array' or jsonb_array_length(rows_in)>1500 then raise exception 'Detalle inválido'; end if;
 for r in select value from jsonb_array_elements(rows_in) loop
   if jsonb_typeof(r) is distinct from 'object' or not exists(select from jsonb_array_elements(f.roster) x where x->>'id'=r->>'executive')
     or coalesce(r->>'status','') not in ('Gestión','Sin entrevistas','Sin ventas','Licencia','Curso','Vacaciones')
     or length(r::text)>6000 then raise exception 'Ejecutivo o gestión inválidos'; end if;
   if nullif(r->>'source','') is not null and not exists(select from jsonb_array_elements(w.catalog) x where x->>'name'=r->>'source') then raise exception 'Fuente inválida'; end if;
   if nullif(r->>'day','')::date not between w.start_date and w.end_date then raise exception 'Fecha fuera de la semana'; end if;
   foreach k in array array['plan','real','pending','p','r','ufPlan','ufReal','smad'] loop
     if nullif(r->>k,'') is not null then
       if r->>k !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' then raise exception 'Valor numérico inválido'; end if;
       v:=(r->>k)::numeric;
       if k in ('plan','real','pending') and trunc(v)<>v then raise exception 'Las entrevistas requieren cantidades enteras'; end if;
     end if;
   end loop;
   if complete and r->>'status'='Gestión' and (nullif(r->>'source','') is null or
     coalesce(nullif(r->>'plan',''),nullif(r->>'real',''),nullif(r->>'pending',''),nullif(r->>'p',''),nullif(r->>'r',''),nullif(r->>'ufPlan',''),nullif(r->>'ufReal','')) is null)
     then raise exception 'Completa la fuente y al menos un resultado por gestión'; end if;
 end loop;
 if complete and exists(select from jsonb_array_elements(f.roster) e where not exists
   (select from jsonb_array_elements(rows_in) item where item->>'executive'=e->>'id')) then raise exception 'Faltan ejecutivos por informar'; end if;
end $$;
create function public.pdr_commercial_form(p_token text,p_action text default 'read',p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare f commercial.forms; w commercial.weeks; h bytea; next_state text;
begin
 if length(p_token) is distinct from 64 or length(p_data::text)>2000000 then raise exception 'Enlace o datos inválidos'; end if;
 h:=sha256(convert_to(p_token,'UTF8'));
 select s.* into w from commercial.weeks s join commercial.forms a on a.week=s.id where a.digest=h;
 if not found then raise exception 'Enlace vencido o revocado'; end if;
 perform pg_advisory_xact_lock(hashtext('pdr.commercial'),hashtext(w.unit));
 select * into f from commercial.forms where digest=h and expires>clock_timestamp();
 if not found or exists(select from commercial.weeks where id=w.id and closed) then raise exception 'Enlace vencido o revocado'; end if;
 if p_action in ('draft','submit') then
   if p_action='submit' and f.state='Recibido' and f.reported=p_data->'rows' then return jsonb_build_object('version',f.version,'state',f.state); end if;
   if f.state not in ('Enlace generado','En edición','Devuelto') or f.version is distinct from (p_data->>'version')::int then raise exception 'El formulario cambió. Vuelve a abrirlo antes de editar'; end if;
   perform commercial.check_rows(p_data->'rows',f,w,p_action='submit');
   next_state:=case when p_action='submit' then 'Recibido' else 'En edición' end;
   update commercial.forms set reported=p_data->'rows',state=next_state,version=version+1 where id=f.id returning * into f;
   insert into commercial.audit(unit,action,record_id) values(w.unit,p_action,f.id);
 elsif p_action<>'read' or p_action is null then raise exception 'Acción inválida'; end if;
 return jsonb_build_object('name',f.name,'unit',w.unit,'start_date',w.start_date,'end_date',w.end_date,'catalog',w.catalog,
   'roster',f.roster,'rows',f.reported,'state',f.state,'version',f.version,'reason',f.reason);
end $$;
revoke all on function public.pdr_commercial_form(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.pdr_commercial_form(text,text,jsonb) to anon,authenticated;

create function commercial.member_save(u text,p jsonb) returns uuid language plpgsql set search_path='' as $$
declare mid uuid:=coalesce((p->>'id')::uuid,gen_random_uuid()); boss uuid:=(nullif(p->>'parent',''))::uuid; d date:=(p->>'effective')::date;
begin
 if d is null then raise exception 'Falta la vigencia'; end if;
 if boss is not null and not exists(select from commercial.roster(u,d) where id=boss and parent is null and status<>'Inactivo') then raise exception 'Coordinador no vigente'; end if;
 if exists(select from commercial.members where unit=u and id=mid and (parent is null)<>(boss is null)) then raise exception 'El tipo de integrante no puede cambiar'; end if;
 if boss is null and p->>'status'='Inactivo' and exists(select from commercial.roster(u,d) where parent=mid and status<>'Inactivo') then raise exception 'Reasigna primero los ejecutivos vigentes'; end if;
 insert into commercial.members values(u,mid,d,trim(p->>'name'),boss,p->>'status')
 on conflict(unit,id,effective) do update set name=excluded.name,parent=excluded.parent,status=excluded.status;
 return mid;
end $$;

create function public.pdr_commercial(p_unit text,p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid(); admin_access boolean; w commercial.weeks; f commercial.forms; entry jsonb;
 rid uuid; raw_token text; previous jsonb; result jsonb:='{}'; d date; until_day date; rev int; pending int; st text;
begin
 if actor_id is not null then
   with claimed as (
     delete from commercial.invites where email_hash=(select sha256(convert_to(lower(trim(email)),'UTF8'))
       from auth.users where id=actor_id and email_confirmed_at is not null)
       and scope in (p_unit,'GLOBAL') returning scope
   ) insert into commercial.access select actor_id,scope from claimed on conflict do nothing;
 end if;
 select exists(select from commercial.access where user_id=actor_id and scope='GLOBAL') into admin_access;
 if actor_id is null or not exists(select from commercial.units where id=p_unit) or
 (not admin_access and not exists(select from commercial.access where user_id=actor_id and scope=p_unit)) then raise exception 'Sin acceso a esta unidad' using errcode='42501'; end if;
 if length(p_data::text)>3000000 then raise exception 'Carga demasiado grande'; end if;
 perform pg_advisory_xact_lock(hashtext('pdr.commercial'),hashtext(p_unit));
 if p_action='load' then
   return jsonb_build_object('admin',admin_access,'roster',coalesce((select jsonb_agg(to_jsonb(x) order by x.name) from commercial.roster(p_unit,coalesce((p_data->>'asOf')::date,(now() at time zone 'America/Santiago')::date)) x),'[]'),
   'weeks',coalesce((select jsonb_agg(to_jsonb(s)-'catalog' order by start_date desc) from commercial.weeks s where unit=p_unit),'[]'),
   'events',coalesce((select jsonb_agg(to_jsonb(e) order by day,begins) from commercial.events e where unit=p_unit),'[]'),
   'deadlines',coalesce((select jsonb_agg(jsonb_build_object('day',t.due,'title',t.title,'status',t.status)) from commercial.tasks t join commercial.minutes m on m.id=t.minute join commercial.weeks s on s.id=m.week where s.unit=p_unit and t.status in ('Pendiente','En progreso')),'[]'),
   'sources',coalesce((select jsonb_agg(to_jsonb(c) order by c.name) from commercial.sources c),'[]'));
 end if;
 if p_action in ('week','link','revoke','review','manual','minute','task','status','close','reopen','history') then
   select * into w from commercial.weeks where id=(p_data->>'week')::uuid and unit=p_unit;
   if not found then raise exception 'Semana no disponible'; end if;
   if p_action='week' then return commercial.week_data(w.id); end if;
   if p_action='history' then return coalesce((select jsonb_agg(to_jsonb(h) order by revision desc) from commercial.history h where h.week=w.id),'[]'); end if;
   if w.closed and p_action<>'reopen' then raise exception 'La semana está cerrada'; end if;
 end if;
 if p_action in ('link','revoke','review','manual') then
   select * into f from commercial.forms where id=(p_data->>'form')::uuid and week=w.id;
   if not found then raise exception 'Formulario no disponible'; end if;
   if (p_data->>'version')::int is distinct from f.version then raise exception 'Los datos cambiaron. Actualiza la semana'; end if;
   rid:=f.id;
 end if;
 case p_action
 when 'member' then
   rid:=commercial.member_save(p_unit,p_data);
 when 'import' then
   if jsonb_typeof(p_data->'members') is distinct from 'array' or jsonb_array_length(p_data->'members') not between 1 and 2500 then raise exception 'Importación inválida'; end if;
   for entry in select value from jsonb_array_elements(p_data->'members') loop perform commercial.member_save(p_unit,entry); end loop;
 when 'source' then
   if not admin_access or length(trim(p_data->>'name')) not between 1 and 80 then raise exception 'Catálogo no autorizado'; end if;
   insert into commercial.sources values(trim(p_data->>'name'),nullif(p_data->>'grouping','')) on conflict(name) do update set grouping=excluded.grouping;
 when 'access' then
   if not admin_access or p_data->>'scope' not in ('GLOBAL','PIONEROS','MATRIX','OLIMPO') then raise exception 'Permiso no autorizado'; end if;
   select id into rid from auth.users where lower(email)=lower(trim(p_data->>'email')) and email_confirmed_at is not null;
   if rid is null or rid=actor_id then raise exception 'Se requiere otra cuenta con correo verificado'; end if;
   if p_data->>'mode'='grant' then insert into commercial.access values(rid,p_data->>'scope') on conflict do nothing;
   elsif p_data->>'mode'='remove' then delete from commercial.access where user_id=rid and scope=p_data->>'scope';
   else raise exception 'Acción inválida'; end if;
 when 'new_week' then
   d:=(p_data->>'start')::date; until_day:=(p_data->>'end')::date;
   if nullif(trim(p_data->>'period'),'') is null or exists(select from commercial.weeks where unit=p_unit and daterange(start_date,end_date,'[]') && daterange(d,until_day,'[]')) then raise exception 'Revisa el período y las semanas superpuestas'; end if;
   insert into commercial.weeks(unit,start_date,end_date,period,target,catalog) values(p_unit,d,until_day,p_data->>'period',nullif(p_data->>'target','')::numeric,(select jsonb_agg(to_jsonb(c) order by c.name) from commercial.sources c)) returning id into rid;
   insert into commercial.forms(week,coordinator,name,roster)
   select rid,c.id,c.name,coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'status',e.status) order by name) from commercial.roster(p_unit,d) e where e.parent=c.id and e.status<>'Inactivo'),'[]')
   from commercial.roster(p_unit,d) c where c.parent is null and c.status<>'Inactivo';
   if not found then raise exception 'Agrega un coordinador vigente al inicio de la semana'; end if;
   result:=jsonb_build_object('id',rid);
 when 'link' then
   raw_token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
   update commercial.forms set digest=sha256(convert_to(raw_token,'UTF8')),expires=now()+interval '7 days',
     state=case when state in ('No generado','Revocado') then 'Enlace generado' else state end,version=version+1 where id=f.id;
   result:=jsonb_build_object('token',raw_token);
 when 'revoke' then
   update commercial.forms set digest=null,expires=null,state=case when state in ('Recibido','Aprobado') then state else 'Revocado' end,version=version+1 where id=f.id;
 when 'manual','review' then
   if p_action='review' and f.state not in ('Recibido','Aprobado') then raise exception 'Respuesta aún no recibida'; end if;
   previous:=jsonb_build_object('reported',f.reported,'approved',f.approved,'state',f.state);
   if p_data->>'decision'='return' then
     if nullif(trim(p_data->>'reason'),'') is null then raise exception 'Indica la corrección solicitada'; end if;
     update commercial.forms set state='Devuelto',reason=p_data->>'reason',approved=null,version=version+1 where id=f.id;
   else
     entry:=case when p_action='manual' then p_data->'rows' else f.reported end;
     perform commercial.check_rows(entry,f,w,true);
     update commercial.forms set approved=entry,state='Aprobado',reason=null,version=version+1 where id=f.id;
   end if;
 when 'event' then
   d:=(p_data->>'day')::date; rid:=coalesce((p_data->>'id')::uuid,gen_random_uuid());
   if exists(select from commercial.events e where e.id=rid and e.unit<>p_unit) or exists(select from commercial.weeks s where s.unit=p_unit and s.closed and (d between s.start_date and s.end_date or exists(select from commercial.events e where e.id=rid and e.day between s.start_date and s.end_date))) then raise exception 'Actividad no editable'; end if;
   if nullif(p_data->>'coordinator','') is not null and not exists(select from commercial.roster(p_unit,d) where id=(p_data->>'coordinator')::uuid and parent is null) then raise exception 'Coordinador inválido'; end if;
   insert into commercial.events values(rid,p_unit,d,p_data->>'title',p_data->>'kind',(p_data->>'begins')::time,(p_data->>'ends')::time,nullif(p_data->>'coordinator','')::uuid,p_data->>'goal',p_data->>'notes',p_data->>'status')
   on conflict(id) do update set day=excluded.day,title=excluded.title,kind=excluded.kind,begins=excluded.begins,ends=excluded.ends,coordinator=excluded.coordinator,goal=excluded.goal,notes=excluded.notes,status=excluded.status where commercial.events.unit=p_unit;
 when 'minute' then
   d:=(p_data->>'day')::date;
   if d not between w.start_date and w.end_date or (nullif(p_data->>'event','') is not null and not exists(select from commercial.events where id=(p_data->>'event')::uuid and unit=p_unit and day=d)) then raise exception 'Fecha o evento fuera de la semana'; end if;
   insert into commercial.minutes(week,event,day,title,participants,goals,topics,agreements,notes) values(w.id,nullif(p_data->>'event','')::uuid,d,p_data->>'title',p_data->>'participants',p_data->>'goals',p_data->>'topics',p_data->>'agreements',p_data->>'notes') returning id into rid;
 when 'task' then
   if not exists(select from commercial.minutes where id=(p_data->>'minute')::uuid and week=w.id) or not exists(select from commercial.forms where week=w.id and coordinator=(p_data->>'coordinator')::uuid) then raise exception 'Responsable o minuta inválidos'; end if;
   insert into commercial.tasks(minute,coordinator,title,due,priority,notes) values((p_data->>'minute')::uuid,(p_data->>'coordinator')::uuid,p_data->>'title',(p_data->>'due')::date,p_data->>'priority',p_data->>'notes') returning id into rid;
 when 'status' then
   update commercial.tasks t set status=p_data->>'status',notes=coalesce(p_data->>'notes',t.notes) from commercial.minutes m where t.id=(p_data->>'id')::uuid and m.id=t.minute and m.week=w.id returning t.id into rid;
   if not found then raise exception 'Compromiso no disponible'; end if;
 when 'close' then
   select count(*) into pending from commercial.forms where week=w.id and approved is null;
   if (pending>0 or not exists(select from commercial.minutes where week=w.id)) and nullif(trim(p_data->>'reason'),'') is null then raise exception 'Justifica el cierre con pendientes'; end if;
   update commercial.weeks set closed=true where id=w.id;
   update commercial.forms set digest=null,expires=null,version=version+1 where week=w.id;
   select coalesce(max(revision),0)+1 into rev from commercial.history where week=w.id;
   insert into commercial.history values(w.id,rev,commercial.week_data(w.id),actor_id,now(),(p_data->>'date')::date,p_data->>'reason'); rid:=w.id;
 when 'reopen' then
   if not admin_access or not w.closed or nullif(trim(p_data->>'reason'),'') is null then raise exception 'La reapertura requiere autorización y motivo'; end if;
   update commercial.weeks set closed=false where id=w.id; rid:=w.id;
 else raise exception 'Acción comercial inválida';
 end case;
 insert into commercial.audit(unit,actor,action,record_id,before_value,after_value) values(p_unit,actor_id,p_action,rid,previous,case when p_action='import' then jsonb_build_object('count',jsonb_array_length(p_data->'members')) else p_data end);
 return result;
end $$;
revoke all on all functions in schema commercial from public,anon,authenticated;
revoke all on function public.pdr_commercial(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.pdr_commercial(text,text,jsonb) to authenticated;
