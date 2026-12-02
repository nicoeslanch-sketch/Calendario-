alter table commercial.public_roster add column available boolean not null default true;
alter table commercial.public_roster add column generation integer not null default 0;

-- Publish availability only. Detailed personnel states and contact addresses stay in the owner's workspace.
update commercial.public_roster b set available=false
where exists(select from commercial.roster(b.unit,current_date) m
  where regexp_replace(m.name,'[[:space:]]*[(][0-9]{1,2}/[0-9]{1,2}/[0-9]{4}[)][[:space:]]*$','')=b.name and m.status<>'Activo');

with changes as (
 select w.unit,(r->>'id')::uuid id,r->>'name' name,nullif(r->>'parent','')::uuid parent,
 (r->>'status'='Activo') available,(r->>'effective')::date effective
 from commercial.public_workspaces w cross join lateral jsonb_array_elements(w.state->'roster') r
 left join commercial.public_roster b on b.id=(r->>'id')::uuid
 where b.id is null or (r->>'name',nullif(r->>'parent',''),r->>'status') is distinct from (b.name,b.parent::text,'Activo')
)
insert into commercial.public_roster(unit,id,name,parent,available,effective,generation)
select distinct unit,id,name,parent,available,effective,1 from changes
on conflict(id) do update set name=excluded.name,parent=excluded.parent,available=excluded.available,effective=excluded.effective,generation=1;

create function public.pdr_shared_member(p_unit text,p_token text,p_data jsonb,p_member uuid,p_generation int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare original commercial.public_roster; member jsonb; boss uuid; result jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('commercial.shared.roster'),hashtext(p_unit));
 select * into original from commercial.public_roster where id=p_member;
 if found and (original.unit<>p_unit or original.generation<>p_generation) then return '{"conflict":true}'; end if;
 if original.id is null and p_generation<>-1 then return '{"conflict":true}'; end if;
 select r into strict member from jsonb_array_elements(p_data->'state'->'roster') r where r->>'id'=p_member::text;
 boss:=nullif(member->>'parent','')::uuid;
 if p_generation is null or length(trim(member->>'name')) not between 2 and 140
 or coalesce(member->>'status','') not in ('Activo','Inactivo','Licencia','Curso','Vacaciones','Finiquitado')
 or (original.id is not null and (original.parent is null)<>(boss is null))
 or (boss is not null and not exists(select from commercial.public_roster where id=boss and unit=p_unit and parent is null))
 then raise exception 'Integrante o coordinador inválido'; end if;
 result:=public.pdr_commercial_public(p_unit,'save',p_token,p_data);
 if result ? 'conflict' then return result; end if;
 insert into commercial.public_roster as b(unit,id,name,parent,available,effective,generation)
 values(p_unit,p_member,trim(member->>'name'),boss,member->>'status'='Activo',(member->>'effective')::date,1)
 on conflict(id) do update set name=excluded.name,parent=excluded.parent,available=excluded.available,
 effective=excluded.effective,generation=b.generation+1;
 return result;
end $$;
revoke all on function public.pdr_shared_member(text,text,jsonb,uuid,int) from public,anon,authenticated;
grant execute on function public.pdr_shared_member(text,text,jsonb,uuid,int) to anon,authenticated;
create function public.pdr_commercial_changes(p_unit text,p_token text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('revision',coalesce((select revision from commercial.public_workspaces where unit=p_unit and key_hash=sha256(convert_to(p_token,'UTF8'))),0),
 'roster',coalesce((select sum(generation) from commercial.public_roster where unit=p_unit),0))
$$;
revoke all on function public.pdr_commercial_changes(text,text) from public,anon,authenticated;
grant execute on function public.pdr_commercial_changes(text,text) to anon,authenticated;
