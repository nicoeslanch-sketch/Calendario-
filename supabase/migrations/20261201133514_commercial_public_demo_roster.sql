-- Only the names from the roster authorized for the public demo are copied.
-- Operational roster changes are not published automatically.
create table commercial.public_demo_coordinators (
  unit text not null references commercial.units(id),
  ordinal integer not null,
  name text not null,
  primary key(unit,ordinal)
);
alter table commercial.public_demo_coordinators enable row level security;
revoke all on commercial.public_demo_coordinators from public,anon,authenticated;

insert into commercial.public_demo_coordinators(unit,ordinal,name)
select u.id,row_number() over(partition by u.id order by r.name,r.id)::integer,r.name
from commercial.units u
cross join lateral commercial.roster(u.id,date '2026-11-30') r
where u.id in ('PIONEROS','MATRIX','OLIMPO') and r.parent is null and r.status<>'Inactivo';

do $$
begin
  if exists(select 1 from commercial.public_demo_coordinators) and exists (
    select 1 from (values ('PIONEROS',6),('MATRIX',4),('OLIMPO',5)) expected(id,quantity)
    where expected.quantity<>(select count(*) from commercial.public_demo_coordinators c where c.unit=expected.id)
  ) then
    raise exception 'La cantidad de coordinadores no coincide con la dotación autorizada.';
  end if;
end $$;

create function public.pdr_commercial_demo_roster(p_unit text) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(c.name order by c.ordinal),'[]')
  from commercial.public_demo_coordinators c
  where c.unit=p_unit
$$;
revoke all on function public.pdr_commercial_demo_roster(text) from public,anon,authenticated;
grant execute on function public.pdr_commercial_demo_roster(text) to anon,authenticated;
