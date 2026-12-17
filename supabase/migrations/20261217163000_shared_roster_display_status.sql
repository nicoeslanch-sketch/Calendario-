alter table commercial.public_roster
  add column public_status text check (public_status is null or
    (not available and public_status in ('Licencia', 'Curso')));

create or replace function public.pdr_shared_member(p_unit text,p_token text,p_data jsonb,p_member uuid,p_generation int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare original commercial.public_roster; member jsonb; boss uuid; result jsonb; display_status text;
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
 display_status:=case when member->>'status' in ('Licencia','Curso') then member->>'status' end;
 insert into commercial.public_roster as b(unit,id,name,parent,available,effective,generation,public_status)
 values(p_unit,p_member,trim(member->>'name'),boss,member->>'status'='Activo',(member->>'effective')::date,1,display_status)
 on conflict(id) do update set name=excluded.name,parent=excluded.parent,available=excluded.available,
 effective=excluded.effective,generation=b.generation+1,public_status=excluded.public_status;
 return result;
end $$;
