-- Independent of public workspace sessions. Only the scoped RPC can read snapshots.
create schema pdr_productivity;
revoke all on schema pdr_productivity from public;
create table pdr_productivity.admin (
  singleton boolean primary key default true check(singleton),
  password_hash text not null,
  failures int not null default 0,
  last_failure timestamptz,
  manager_hash bytea
);
create table pdr_productivity.sessions (
  digest bytea primary key, expires timestamptz not null
);
create table pdr_productivity.snapshots (
  cut date primary key, version uuid not null default gen_random_uuid(),
  published timestamptz not null default now(), report jsonb not null
);
alter table pdr_productivity.admin enable row level security;
alter table pdr_productivity.sessions enable row level security;
alter table pdr_productivity.snapshots enable row level security;
revoke all on all tables in schema pdr_productivity from public,anon,authenticated;

create function pdr_productivity.handle(p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  cfg pdr_productivity.admin;
  secret text;
  fingerprint bytea;
  wanted text:=p_data->>'scope';
  snapshot pdr_productivity.snapshots;
  payload jsonb;
  dates jsonb;
  denied constant jsonb:='{"error":"denied"}';
begin
  if p_action='login' then
    select * into cfg from pdr_productivity.admin for update;
    if not found or (cfg.failures>=6 and cfg.last_failure>now()-interval '5 minutes') then
      return '{"error":"wait"}';
    end if;
    secret:=p_data->>'password';
    if secret is null or octet_length(secret) not between 1 and 72 or
        extensions.crypt(secret,cfg.password_hash) is distinct from cfg.password_hash then
      update pdr_productivity.admin set failures=case when last_failure>now()-interval '5 minutes' then failures+1 else 1 end,last_failure=now();
      return denied;
    end if;
    update pdr_productivity.admin set failures=0,last_failure=null;
    delete from pdr_productivity.sessions where expires<=now();
    secret:=encode(extensions.gen_random_bytes(32),'hex');
    insert into pdr_productivity.sessions values (extensions.digest(secret,'sha256'),now()+interval '30 minutes');
    return jsonb_build_object('token',secret,'manager',cfg.manager_hash is not null);
  end if;
  if p_action='read' then
    select extensions.digest(lower(trim(email)),'sha256') into fingerprint from auth.users
      where id=auth.uid() and email_confirmed_at is not null and deleted_at is null;
    if fingerprint is null then return denied; end if;
    if wanted='Gerencia' then
      if not exists(select from pdr_productivity.admin where manager_hash=fingerprint) then return denied; end if;
    elsif wanted is null or wanted not in ('MATRIX','PIONEROS','OLIMPO') or
        not exists(select from commercial.invites where email_hash=fingerprint and scope=wanted) then
      return denied;
    end if;
    select jsonb_agg(cut order by cut desc) into dates from pdr_productivity.snapshots;
    select * into snapshot from pdr_productivity.snapshots
      where (p_data->>'cut') is null or cut=(p_data->>'cut')::date order by cut desc limit 1;
    payload:=snapshot.report;
    if wanted<>'Gerencia' and payload is not null then
      payload:=jsonb_set(payload,'{units}',jsonb_build_object(wanted,payload->'units'->wanted));
    end if;
    return jsonb_build_object('dates',coalesce(dates,'[]'::jsonb),'report',payload);
  end if;
  fingerprint:=extensions.digest(p_data->>'token','sha256');
  if not exists(select from pdr_productivity.sessions where digest=fingerprint and expires>now()) then return denied; end if;
  if p_action='logout' then
    delete from pdr_productivity.sessions where digest=fingerprint;
    return '{"ok":true}';
  elsif p_action='manager' then
    secret:=lower(trim(p_data->>'email'));
    if secret is null or secret !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      or exists(select from commercial.invites where email_hash=extensions.digest(secret,'sha256')) then
      return '{"error":"email"}';
    end if;
    update pdr_productivity.admin set manager_hash=extensions.digest(secret,'sha256');
    return '{"ok":true}';
  elsif p_action='list' then
    return jsonb_build_object('versions',(select coalesce(jsonb_object_agg(cut,version),'{}'::jsonb) from pdr_productivity.snapshots));
  elsif p_action='publish' then
    payload:=p_data->'report';
    if payload is null or octet_length(payload::text)>1000000 or
      (payload ?& array['cut','month','prodCut','prodMonth','units'] and
        (payload->'units') ?& array['PIONEROS','MATRIX','OLIMPO'] and
        jsonb_typeof(payload->'units'->'PIONEROS')='array' and
        jsonb_typeof(payload->'units'->'MATRIX')='array' and
        jsonb_typeof(payload->'units'->'OLIMPO')='array') is not true then
      return '{"error":"invalid"}';
    end if;
    insert into pdr_productivity.snapshots as s(cut,report) values((payload->>'cut')::date,payload)
      on conflict (cut) do update set report=excluded.report,version=gen_random_uuid(),published=now()
      where s.version::text=p_data->>'version'
      returning * into snapshot;
    if not found then return '{"error":"conflict"}'; end if;
    return jsonb_build_object('ok',true,'version',snapshot.version);
  end if;
  return denied;
end $$;
create function public.pdr_productivity(p_action text,p_data jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select pdr_productivity.handle(p_action,p_data);
$$;
revoke all on function pdr_productivity.handle(text,jsonb),public.pdr_productivity(text,jsonb) from public;
grant usage on schema pdr_productivity to anon,authenticated;
grant execute on function pdr_productivity.handle(text,jsonb),public.pdr_productivity(text,jsonb) to anon,authenticated;
