-- Apply only to the dedicated Maps multiplayer project.
begin;
create schema if not exists maps_private;
revoke all on schema maps_private from public, anon, authenticated;
grant usage on schema maps_private to service_role;

create table maps_private.rooms (
  id uuid primary key,
  code text unique not null check (code ~ '^[A-Z2-9]{6}$'),
  topic uuid unique not null,
  revision bigint not null default 0,
  expires_at timestamptz not null default now() + interval '24 hours',
  state jsonb not null
);
create index maps_rooms_expiry on maps_private.rooms (expires_at);
create table maps_private.rate_windows (
  bucket text not null,
  window_start timestamptz not null,
  attempts integer not null,
  primary key (bucket, window_start)
);
alter table maps_private.rooms enable row level security;
alter table maps_private.rate_windows enable row level security;
grant select, insert, update, delete on all tables in schema maps_private to service_role;

create function public.maps_create(p_id uuid, p_code text, p_topic uuid, p_state jsonb)
returns boolean language sql set search_path = '' as $$
  with inserted as (
    insert into maps_private.rooms(id, code, topic, state)
      values (p_id, p_code, p_topic, p_state) on conflict do nothing returning id
  )
  select exists(select 1 from inserted);
$$;

create function public.maps_read(p_id uuid, p_code text)
returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(r) from maps_private.rooms r
    where (r.id = p_id or r.code = p_code) and r.expires_at > now();
$$;

create function public.maps_write(
  p_id uuid, p_revision bigint, p_code text, p_topic uuid, p_state jsonb,
  p_activity boolean, p_notify boolean, p_close boolean
) returns boolean language plpgsql set search_path = '' as $$
declare
  updated bigint;
begin
  update maps_private.rooms
    set state = p_state, revision = revision + 1, code = p_code, topic = p_topic,
        expires_at = case when p_close then now()
          when p_activity then now() + interval '24 hours' else expires_at end
    where id = p_id and revision = p_revision and expires_at > now()
    returning revision into updated;
  if not found then return false; end if;
  if p_notify then
    begin
      perform realtime.send(jsonb_build_object('revision', updated), 'changed', 'maps:' || p_topic::text, true);
    exception when others then
      raise log 'Maps Realtime invalidation failed (%)', SQLSTATE;
    end;
  end if;
  return true;
exception when unique_violation then
  return false;
end;
$$;

create function public.maps_allow(p_bucket text, p_seconds integer, p_limit integer)
returns boolean language sql set search_path = '' as $$
  insert into maps_private.rate_windows(bucket, window_start, attempts)
    values (p_bucket, to_timestamp(floor(extract(epoch from now()) / p_seconds) * p_seconds), 1)
    on conflict (bucket, window_start) do update set attempts = maps_private.rate_windows.attempts + 1
    returning attempts <= p_limit;
$$;

-- Check private topics without granting direct access to member credentials.
create function maps_private.can_listen(channel text, sending boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from maps_private.rooms r
    cross join lateral jsonb_each(r.state->'members') member
    where r.topic = case when split_part(channel,':',2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part(channel,':',2)::uuid end
      and r.expires_at > now() and member.value->>'user' = (select auth.uid())::text
      and (
        (not sending and channel = 'maps:' || r.topic::text)
        or exists (
          select 1 from jsonb_object_keys(r.state->'members') as target(id)
          where channel = 'maps:' || r.topic::text || ':cursor:' || target.id
            and (not sending or target.id = member.key)
        )
      )
  );
$$;
revoke execute on function maps_private.can_listen(text,boolean) from public, anon;
grant usage on schema maps_private to authenticated;
grant execute on function maps_private.can_listen(text,boolean) to authenticated;
create policy "Maps members receive private broadcasts"
  on realtime.messages for select to authenticated
  using (extension = 'broadcast' and maps_private.can_listen((select realtime.topic())));
create policy "Maps members send only their own cursors"
  on realtime.messages for insert to authenticated
  with check (extension = 'broadcast' and maps_private.can_listen((select realtime.topic()),true));

create function maps_private.cleanup()
returns void language sql set search_path = '' as $$
  delete from maps_private.rooms where expires_at <= now();
  delete from maps_private.rate_windows where window_start < now() - interval '1 day';
$$;
revoke execute on function maps_private.cleanup() from public, anon, authenticated;
do $$
begin
  if exists(select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('grifmaps-lobby-cleanup', '23 * * * *', 'select maps_private.cleanup()');
  end if;
end;
$$;
revoke execute on function public.maps_create(uuid,text,uuid,jsonb),
  public.maps_read(uuid,text), public.maps_write(uuid,bigint,text,uuid,jsonb,boolean,boolean,boolean),
  public.maps_allow(text,integer,integer) from public, anon, authenticated;
grant execute on function public.maps_create(uuid,text,uuid,jsonb),
  public.maps_read(uuid,text), public.maps_write(uuid,bigint,text,uuid,jsonb,boolean,boolean,boolean),
  public.maps_allow(text,integer,integer) to service_role;
commit;
