-- Temporary open reader mode, explicitly scoped by the selected public profile.
-- Restore the verified reader function before enforcing individual access.
create or replace function pdr_productivity.handle(p_action text,p_data jsonb)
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
    select * into cfg from pdr_productivity.admin where singleton for update;
    if not found or (cfg.failures>=6 and cfg.last_failure>now()-interval '5 minutes') then
      return '{"error":"wait"}';
    end if;
    secret:=p_data->>'password';
    if secret is null or octet_length(secret) not between 1 and 72 or
        extensions.crypt(secret,cfg.password_hash) is distinct from cfg.password_hash then
      update pdr_productivity.admin set failures=case when last_failure>now()-interval '5 minutes' then failures+1 else 1 end,last_failure=now() where singleton;
      return denied;
    end if;
    update pdr_productivity.admin set failures=0,last_failure=null where singleton;
    delete from pdr_productivity.sessions where expires<=now();
    secret:=encode(extensions.gen_random_bytes(32),'hex');
    insert into pdr_productivity.sessions values (extensions.digest(secret,'sha256'),now()+interval '30 minutes');
    return jsonb_build_object('token',secret);
  end if;
  if p_action='read' then
    if wanted is null or wanted not in ('Gerencia','MATRIX','PIONEROS','OLIMPO') then return denied; end if;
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
