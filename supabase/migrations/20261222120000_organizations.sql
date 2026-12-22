-- Rooms of an organization (docs/plan-wielodostepnosc.md, step 2).
--
-- * A room belongs to an organization of the suite (its alias) or to nobody. A room of an organization is only for
--   that organization's members with the `member` role of the `sprintdeck` client: to anyone else it does not exist
--   (the same `room_not_found` as an unknown slug), and RLS and Realtime cut off a participant who lost the role.
-- * A person's organizations come only from a credential the Sprintdeck server signs right after a suite sign-in
--   (HMAC-SHA256 with the secret `sprintdeck_org_secret` in Supabase Vault), bound to the caller's keycloak identity:
--   Supabase Auth keeps no organization claim (step 1, scripts/check-suite-identity.mjs). They hold for 12 hours.
-- * Rooms without an organization work as before. `private.config.anonymous_rooms = false` (the suite server, plan
--   decision 3) stops new ones.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

alter table public.rooms add column organization text check (organization ~ '^[a-z0-9][a-z0-9-]{0,62}$');
create index rooms_organization on public.rooms (organization) where organization is not null;
grant select (organization) on public.rooms to authenticated;

create table private.user_organizations (
  user_id      uuid not null references auth.users on delete cascade,
  organization text not null check (organization ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  roles        text[] not null,
  refreshed_at timestamptz not null default now(),
  primary key (user_id, organization)
);

create table private.config (
  id              boolean primary key default true check (id),
  anonymous_rooms boolean not null default true
);
insert into private.config default values;
revoke all on private.user_organizations, private.config from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.b64url_decode(p_value text)
returns bytea
language sql immutable set search_path = ''
as $$
  select decode(rpad(translate(p_value, '-_', '+/'), ((length(p_value) + 3) / 4) * 4, '='), 'base64');
$$;

create function private.b64url_hmac(p_data text, p_secret text)
returns text
language sql immutable set search_path = ''
as $$
  select rtrim(translate(encode(extensions.hmac(p_data, p_secret, 'sha256'), 'base64'), E'+/\n', '-_'), '=');
$$;

-- The caller's roles in an organization, from a credential no older than 12 hours; empty otherwise.
create function private.user_roles(p_organization text)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select roles from private.user_organizations
    where user_id = (select auth.uid()) and organization = p_organization
      and refreshed_at > now() - interval '12 hours'
  ), '{}');
$$;

-- Whether the caller may see and enter a room at all: one without an organization, or a member of its organization.
create function private.can_enter(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select r.organization is null or 'member' = any(private.user_roles(r.organization))
    from public.rooms r where r.id = p_room_id
  ), false);
$$;

revoke all on function private.b64url_decode(text) from public;
revoke all on function private.b64url_hmac(text, text) from public;
revoke all on function private.user_roles(text) from public;
revoke all on function private.can_enter(uuid) from public;
grant execute on function private.can_enter(uuid) to authenticated;

-- RLS (every room table) and Realtime (`room:<id>`) read membership here, so they follow can_enter too.
create or replace function private.is_room_member(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.participants
    where room_id = p_room_id and user_id = (select auth.uid())
  ) and private.can_enter(p_room_id);
$$;

-- Every room RPC but create_room, join_room and get_room_preview goes through here.
create or replace function private.require_participant(p_room_id uuid, p_host boolean default false, p_open boolean default true)
returns public.participants
language plpgsql set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_participant public.participants;
  v_status text;
begin
  select status into v_status from public.rooms where id = p_room_id;
  if v_status is null or not private.can_enter(p_room_id) then
    perform private.fail('room_not_found', 'P0002');
  end if;

  select * into v_participant from public.participants where room_id = p_room_id and user_id = v_uid;
  if v_participant.id is null then
    perform private.fail('not_a_member', '42501');
  end if;
  if p_host and v_participant.role <> 'host' then
    perform private.fail('not_host', '42501');
  end if;
  if p_open and v_status <> 'open' then
    perform private.fail('room_closed');
  end if;
  if p_open then
    perform private.throttle('write', 120, interval '1 minute');
  end if;
  return v_participant;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: the caller's organizations
-- ---------------------------------------------------------------------------

-- Replaces the caller's organizations with those of a credential the Sprintdeck server signed:
-- `v1.<base64url JSON { sub, orgs: { <alias>: [<role>] }, iat, exp }>.<base64url HMAC-SHA256 of "v1.<payload>">`.
-- `sub` must be the caller's keycloak identity; the credential lives at most 5 minutes.
create function public.set_suite_organizations(p_credential text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_secret text;
  v_parts text[];
  v_payload jsonb;
  v_now numeric := extract(epoch from now());
  v_org text;
  v_roles jsonb;
begin
  perform private.throttle('organizations', 30, interval '1 hour');
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'sprintdeck_org_secret' limit 1;
  if v_secret is null or length(v_secret) < 32 then
    perform private.fail('organizations_unavailable');
  end if;

  if p_credential is null or length(p_credential) > 8192
     or p_credential !~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' then
    perform private.fail('invalid_credential', '22023');
  end if;
  v_parts := string_to_array(p_credential, '.');
  -- Compared as digests, so the time taken says nothing about the expected signature.
  if extensions.digest(private.b64url_hmac('v1.' || v_parts[2], v_secret), 'sha256')
     <> extensions.digest(v_parts[3], 'sha256') then
    perform private.fail('invalid_credential', '42501');
  end if;
  begin
    v_payload := convert_from(private.b64url_decode(v_parts[2]), 'UTF8')::jsonb;
  exception when others then
    perform private.fail('invalid_credential', '22023');
  end;

  if jsonb_typeof(v_payload) <> 'object' or jsonb_typeof(v_payload -> 'sub') is distinct from 'string'
     or jsonb_typeof(v_payload -> 'iat') is distinct from 'number'
     or jsonb_typeof(v_payload -> 'exp') is distinct from 'number'
     or jsonb_typeof(v_payload -> 'orgs') is distinct from 'object' then
    perform private.fail('invalid_credential', '22023');
  end if;
  if (v_payload ->> 'exp')::numeric < v_now or (v_payload ->> 'iat')::numeric > v_now + 60
     or (v_payload ->> 'exp')::numeric - (v_payload ->> 'iat')::numeric > 300 then
    perform private.fail('credential_expired', '42501');
  end if;
  if not exists (
    select 1 from auth.identities
    where user_id = v_uid and provider = 'keycloak' and provider_id = v_payload ->> 'sub'
  ) then
    perform private.fail('credential_not_yours', '42501');
  end if;
  if (select count(*) from jsonb_object_keys(v_payload -> 'orgs')) > 50 then
    perform private.fail('invalid_credential', '22023');
  end if;

  -- A failure below rolls the whole call back, so the old organizations stay.
  delete from private.user_organizations where user_id = v_uid;
  for v_org, v_roles in select key, value from jsonb_each(v_payload -> 'orgs') loop
    if v_org !~ '^[a-z0-9][a-z0-9-]{0,62}$' or jsonb_typeof(v_roles) <> 'array' or jsonb_array_length(v_roles) > 20
       or exists (
         select 1 from jsonb_array_elements(v_roles) r
         where jsonb_typeof(r) <> 'string' or r #>> '{}' !~ '^[a-z][a-z0-9_-]{0,63}$'
       ) then
      perform private.fail('invalid_credential', '22023');
    end if;
    insert into private.user_organizations (user_id, organization, roles)
    values (v_uid, v_org, array(select jsonb_array_elements_text(v_roles)));
  end loop;

  return public.get_my_organizations();
end;
$$;

-- The caller's organizations that still hold (credential no older than 12 hours).
create function public.get_my_organizations()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('organization', organization, 'roles', to_jsonb(roles),
                                               'refreshed_at', refreshed_at) order by organization), '[]'::jsonb)
  from private.user_organizations
  where user_id = (select auth.uid()) and refreshed_at > now() - interval '12 hours';
$$;

revoke all on function public.set_suite_organizations(text) from public, anon;
revoke all on function public.get_my_organizations() from public, anon;
grant execute on function public.set_suite_organizations(text) to authenticated;
grant execute on function public.get_my_organizations() to authenticated;

-- ---------------------------------------------------------------------------
-- RPC: rooms
-- ---------------------------------------------------------------------------

-- create_room gains the room's organization: one where the caller has the `member` role, or none (only while
-- private.config allows rooms without an organization).
drop function public.create_room(text, text, text);
create function public.create_room(p_title text, p_display_name text, p_deck text default 'fibonacci',
                                   p_organization text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_title text := private.clean_text(p_title, 120, 'invalid_title');
  v_name text := private.clean_text(p_display_name, 32, 'invalid_display_name');
  v_secret text := rtrim(translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/', '-_'), '=');
  v_room public.rooms;
  v_participant_id uuid;
begin
  if private.deck_cards(p_deck) is null then
    perform private.fail('invalid_deck', '22023');
  end if;
  if p_organization is null then
    if not (select anonymous_rooms from private.config) then
      perform private.fail('organization_required', '42501');
    end if;
  elsif not ('member' = any(private.user_roles(p_organization))) then
    perform private.fail('not_in_organization', '42501');
  end if;
  if (select count(*) from public.rooms where owner_id = v_uid and created_at > now() - interval '1 hour') >= 10 then
    perform private.fail('rate_limited');
  end if;

  loop
    begin
      insert into public.rooms (slug, title, deck, owner_id, host_secret_hash, organization)
      values (private.random_slug(), v_title, p_deck, v_uid, private.hash_secret(v_secret), p_organization)
      returning * into v_room;
      exit;
    exception when unique_violation then
      -- slug collision (practically impossible): try another one
    end;
  end loop;

  insert into public.participants (room_id, user_id, display_name, role)
  values (v_room.id, v_uid, v_name, 'host')
  returning id into v_participant_id;

  return jsonb_build_object(
    'room_id', v_room.id,
    'slug', v_room.slug,
    'participant_id', v_participant_id,
    'host_secret', v_secret,
    'organization', v_room.organization
  );
end;
$$;

revoke all on function public.create_room(text, text, text, text) from public, anon;
grant execute on function public.create_room(text, text, text, text) to authenticated;

-- A room the caller may not enter has no preview: the same answer as an unknown slug.
create or replace function public.get_room_preview(p_slug text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_room public.rooms;
begin
  perform private.require_user();
  select * into v_room from public.rooms where slug = p_slug;
  if v_room.id is null or not private.can_enter(v_room.id) then
    return null;
  end if;

  return jsonb_build_object(
    'title', v_room.title,
    'status', v_room.status,
    'deck', v_room.deck,
    'organization', v_room.organization,
    'participant_count', (select count(*) from public.participants where room_id = v_room.id),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object('display_name', p.display_name, 'role', p.role)
                       order by (p.role = 'host') desc, p.joined_at)
      from (
        select * from public.participants where room_id = v_room.id
        order by (role = 'host') desc, joined_at limit 5
      ) p
    ), '[]'::jsonb),
    'current_item', (
      select jsonb_build_object(
        'title', i.title,
        'position', i.position,
        'item_count', (select count(*) from public.items where room_id = v_room.id),
        'round_status', (select r.status from public.rounds r where r.item_id = i.id order by r.number desc limit 1)
      )
      from public.items i where i.id = v_room.current_item_id
    )
  );
end;
$$;

-- join_room: a room the caller may not enter is `room_not_found`.
create or replace function public.join_room(p_slug text, p_display_name text, p_role text default 'voter')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_name text := private.clean_text(p_display_name, 32, 'invalid_display_name');
  v_room_id uuid;
  v_participant public.participants;
begin
  select id into v_room_id from public.rooms where slug = p_slug;
  if v_room_id is null or not private.can_enter(v_room_id) then
    perform private.fail('room_not_found', 'P0002');
  end if;
  perform private.throttle('write', 120, interval '1 minute');

  select * into v_participant from public.participants where room_id = v_room_id and user_id = v_uid;
  if v_participant.id is not null then
    if v_participant.display_name <> v_name then
      update public.participants set display_name = v_name, last_seen_at = now()
      where id = v_participant.id returning * into v_participant;
      perform private.emit(v_room_id, 'participant_updated', jsonb_build_object('participant_id', v_participant.id));
    end if;
    return jsonb_build_object('room_id', v_room_id, 'participant_id', v_participant.id, 'role', v_participant.role);
  end if;

  if p_role not in ('voter', 'observer') then
    perform private.fail('invalid_role', '22023');
  end if;
  if (select count(*) from public.participants where user_id = v_uid and joined_at > now() - interval '1 hour') >= 30 then
    perform private.fail('rate_limited');
  end if;
  if (select count(*) from public.participants where room_id = v_room_id) >= 50 then
    perform private.fail('room_full');
  end if;

  insert into public.participants (room_id, user_id, display_name, role)
  values (v_room_id, v_uid, v_name, p_role)
  returning * into v_participant;

  perform private.emit(v_room_id, 'participant_joined', jsonb_build_object('participant_id', v_participant.id));
  return jsonb_build_object('room_id', v_room_id, 'participant_id', v_participant.id, 'role', v_participant.role);
end;
$$;

-- ---------------------------------------------------------------------------
-- For the owner, once, on the suite's project (plan step 6): rooms made before this migration by people who signed
-- in through the suite go to the organization the suite server had (SUITE_ORGANIZATION). Not callable through the
-- API; run in the SQL editor: `select private.assign_suite_rooms('<alias>');`
-- ---------------------------------------------------------------------------

create function private.assign_suite_rooms(p_organization text)
returns int
language plpgsql set search_path = ''
as $$
declare
  v_count int;
begin
  if p_organization is null or p_organization !~ '^[a-z0-9][a-z0-9-]{0,62}$' then
    raise exception 'invalid organization alias';
  end if;
  update public.rooms r set organization = p_organization
  where r.organization is null
    and exists (select 1 from auth.identities i where i.user_id = r.owner_id and i.provider = 'keycloak');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.assign_suite_rooms(text) from public;
