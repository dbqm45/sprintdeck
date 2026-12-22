-- Rooms of an organization (docs/plan-wielodostepnosc.md, step 2): organization credentials and isolation.
-- Run with `npm run db:test` (needs the local Supabase stack).
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

-- People: Anna (acme member, host), Ben (beta member only), Cleo (in acme without the member role), Dan (anonymous),
-- Eve (acme member who later loses the role), Finn (acme member).
insert into auth.users (id, aud, role, is_anonymous) values
  ('00000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated', false),
  ('00000000-0000-0000-0000-0000000000b1', 'authenticated', 'authenticated', false),
  ('00000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated', false),
  ('00000000-0000-0000-0000-0000000000d1', 'authenticated', 'authenticated', true),
  ('00000000-0000-0000-0000-0000000000e1', 'authenticated', 'authenticated', false),
  ('00000000-0000-0000-0000-0000000000f1', 'authenticated', 'authenticated', false);
insert into auth.identities (provider_id, user_id, identity_data, provider) values
  ('kc-anna', '00000000-0000-0000-0000-0000000000a1', '{"sub": "kc-anna"}', 'keycloak'),
  ('kc-ben',  '00000000-0000-0000-0000-0000000000b1', '{"sub": "kc-ben"}',  'keycloak'),
  ('kc-cleo', '00000000-0000-0000-0000-0000000000c1', '{"sub": "kc-cleo"}', 'keycloak'),
  ('kc-eve',  '00000000-0000-0000-0000-0000000000e1', '{"sub": "kc-eve"}',  'keycloak'),
  ('kc-finn', '00000000-0000-0000-0000-0000000000f1', '{"sub": "kc-finn"}', 'keycloak');

delete from vault.secrets where name = 'sprintdeck_org_secret';
select vault.create_secret('test-only-org-secret-0123456789abcdef', 'sprintdeck_org_secret');

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create function pg_temp.ctx(p_key text) returns text language sql as $$
  select current_setting('test.' || p_key);
$$;
-- A credential as the Sprintdeck server signs it (built as the test owner, before switching to a person).
create function pg_temp.cred(p_sub text, p_orgs jsonb, p_iat_offset int default 0, p_ttl int default 120,
                             p_secret text default 'test-only-org-secret-0123456789abcdef')
returns text language sql as $$
  with p as (
    select rtrim(translate(encode(convert_to(jsonb_build_object(
      'sub', p_sub, 'orgs', p_orgs,
      'iat', floor(extract(epoch from now())) + p_iat_offset,
      'exp', floor(extract(epoch from now())) + p_iat_offset + p_ttl)::text, 'UTF8'), 'base64'), E'+/\n', '-_'), '=') as b
  )
  select 'v1.' || b || '.' || rtrim(translate(encode(extensions.hmac('v1.' || b, p_secret, 'sha256'), 'base64'),
                                              E'+/\n', '-_'), '=')
  from p;
$$;
grant execute on all functions in schema pg_temp to authenticated;

select set_config('test.anna', pg_temp.cred('kc-anna', '{"acme": ["member"], "beta": []}'), true);
select set_config('test.ben', pg_temp.cred('kc-ben', '{"beta": ["member"]}'), true);
select set_config('test.cleo', pg_temp.cred('kc-cleo', '{"acme": []}'), true);
select set_config('test.eve', pg_temp.cred('kc-eve', '{"acme": ["member"]}'), true);
select set_config('test.eve_left', pg_temp.cred('kc-eve', '{"beta": ["member"]}'), true);
select set_config('test.finn', pg_temp.cred('kc-finn', '{"acme": ["member"]}'), true);
select set_config('test.wrong_key', pg_temp.cred('kc-anna', '{"acme": ["member"]}', p_secret => 'another-secret-0123456789abcdef0123'), true);
select set_config('test.expired', pg_temp.cred('kc-anna', '{"acme": ["member"]}', p_iat_offset => -600), true);
select set_config('test.long', pg_temp.cred('kc-anna', '{"acme": ["member"]}', p_ttl => 3600), true);
select set_config('test.bad_alias', pg_temp.cred('kc-anna', '{"Acme Inc": ["member"]}'), true);
select set_config('test.bad_role', pg_temp.cred('kc-anna', '{"acme": [42]}'), true);

-- ---------------------------------------------------------------- schema
select ok(
  not has_function_privilege('anon', 'public.set_suite_organizations(text)', 'execute'),
  'anon cannot set organizations'
);
select ok(
  not has_table_privilege('authenticated', 'private.user_organizations', 'select')
  and not has_table_privilege('authenticated', 'private.user_organizations', 'insert'),
  'people cannot read or write the organizations table'
);
select ok(
  not has_function_privilege('authenticated', 'private.assign_suite_rooms(text)', 'execute'),
  'assigning old rooms is only for the owner'
);

-- ---------------------------------------------------------------- credentials
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is(
  (select jsonb_agg(o ->> 'organization') from jsonb_array_elements(public.set_suite_organizations(pg_temp.ctx('anna'))) o),
  '["acme", "beta"]'::jsonb, 'a signed credential sets the organizations'
);
select is(
  public.get_my_organizations() -> 0 -> 'roles', '["member"]'::jsonb, 'with their roles'
);
select throws_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('wrong_key')),
  '42501', 'invalid_credential', 'a credential signed with another key is refused');
select throws_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('expired')),
  '42501', 'credential_expired', 'an expired credential is refused');
select throws_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('long')),
  '42501', 'credential_expired', 'a credential living longer than 5 minutes is refused');
select throws_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('bad_alias')),
  '22023', 'invalid_credential', 'an organization that is not an alias is refused');
select throws_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('bad_role')),
  '22023', 'invalid_credential', 'a role that is not a name is refused');
select throws_ok($$ select public.set_suite_organizations('v1.e30.abc') $$,
  '42501', 'invalid_credential', 'a forged signature is refused');
select throws_ok($$ select public.set_suite_organizations('{"acme": ["member"]}') $$,
  '22023', 'invalid_credential', 'anything but a credential is refused');
select is(jsonb_array_length(public.get_my_organizations()), 2, 'a refused credential keeps the organizations');
select throws_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('ben')),
  '42501', 'credential_not_yours', 'another person''s credential is refused');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('anna')),
  '42501', 'credential_not_yours', 'an anonymous session cannot use a credential');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select lives_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('ben')), 'Ben sets beta');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select lives_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('cleo')), 'Cleo sets acme without a role');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select lives_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('eve')), 'Eve sets acme');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('finn')), 'Finn sets acme');

-- ---------------------------------------------------------------- creating rooms
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select set_config('test.created', public.create_room('Acme refinement', 'Anna', 'fibonacci', 'acme')::text, true);
select set_config('test.slug', pg_temp.ctx('created')::jsonb ->> 'slug', true);
select set_config('test.room', pg_temp.ctx('created')::jsonb ->> 'room_id', true);
select is(pg_temp.ctx('created')::jsonb ->> 'organization', 'acme', 'a member creates a room of their organization');
select throws_ok($$ select public.create_room('Beta', 'Anna', 'fibonacci', 'beta') $$,
  '42501', 'not_in_organization', 'no room in an organization where the person has no member role');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok($$ select public.create_room('Acme', 'Ben', 'fibonacci', 'acme') $$,
  '42501', 'not_in_organization', 'no room in another organization');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok($$ select public.create_room('Acme', 'Dan', 'fibonacci', 'acme') $$,
  '42501', 'not_in_organization', 'no organization room for an anonymous session');
select set_config('test.open_slug', public.create_room('Open room', 'Dan') ->> 'slug', true);
select ok(pg_temp.ctx('open_slug') is not null, 'rooms without an organization still work');

-- ---------------------------------------------------------------- members of the organization
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select is(public.get_room_preview(pg_temp.ctx('slug')) ->> 'organization', 'acme', 'a member sees the preview');
select lives_ok(format('select public.join_room(%L, %L)', pg_temp.ctx('slug'), 'Eve'), 'a member joins');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select set_config('test.item', public.add_item(pg_temp.ctx('room')::uuid, 'Checkout page')::text, true);
select set_config('test.round', public.start_round(pg_temp.ctx('item')::uuid)::text, true);
select lives_ok(format('select public.cast_vote(%L, %L)', pg_temp.ctx('round'), '5'), 'the host votes');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select lives_ok(format('select public.cast_vote(%L, %L)', pg_temp.ctx('round'), '8'), 'a member votes');
select is((select count(*)::int from public.items), 1, 'a member reads the items');

-- ---------------------------------------------------------------- other organizations and outsiders
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select is(public.get_room_preview(pg_temp.ctx('slug')), null, 'another organization gets no preview');
select throws_ok(format('select public.join_room(%L, %L)', pg_temp.ctx('slug'), 'Ben'),
  'P0002', 'room_not_found', 'another organization cannot join: the room does not exist for them');
select throws_ok(format('select public.get_room_state(%L)', pg_temp.ctx('slug')),
  'P0002', 'room_not_found', 'another organization reads no state');
select throws_ok(format('select public.claim_host(%L, %L)', pg_temp.ctx('slug'), pg_temp.ctx('created')::jsonb ->> 'host_secret'),
  'P0002', 'room_not_found', 'even the host link does not let another organization in');
select throws_ok(format('select public.get_item_refs(%L)', pg_temp.ctx('slug')),
  'P0002', 'room_not_found', 'another organization reads no item references');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select throws_ok(format('select public.join_room(%L, %L)', pg_temp.ctx('slug'), 'Cleo'),
  'P0002', 'room_not_found', 'in the organization without the member role: no entry');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok(format('select public.join_room(%L, %L)', pg_temp.ctx('slug'), 'Dan'),
  'P0002', 'room_not_found', 'an anonymous session cannot join');

-- ---------------------------------------------------------------- losing the role
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select lives_ok(format('select public.set_suite_organizations(%L)', pg_temp.ctx('eve_left')), 'Eve now only in beta');
select is((select count(*)::int from public.rooms) + (select count(*)::int from public.items)
          + (select count(*)::int from public.votes) + (select count(*)::int from public.participants),
  0, 'a participant who lost the role reads nothing of the room (RLS)');
select ok(not private.is_room_member(pg_temp.ctx('room')::uuid), 'nor its Realtime channel');
select throws_ok(format('select public.cast_vote(%L, %L)', pg_temp.ctx('round'), '3'),
  'P0002', 'room_not_found', 'nor votes in it');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select lives_ok(format('select public.join_room(%L, %L)', pg_temp.ctx('slug'), 'Finn'), 'Finn joins');
reset role;
update private.user_organizations set refreshed_at = now() - interval '13 hours'
where user_id = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select throws_ok(format('select public.get_room_state(%L)', pg_temp.ctx('slug')),
  'P0002', 'room_not_found', 'organizations older than 12 hours no longer let anyone in');

-- ---------------------------------------------------------------- the suite server: no rooms without an organization
reset role;
update private.config set anonymous_rooms = false;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.create_room('Loose', 'Anna') $$,
  '42501', 'organization_required', 'with anonymous rooms off a room needs an organization');

-- ---------------------------------------------------------------- moving old rooms
reset role;
insert into public.rooms (slug, title, owner_id, host_secret_hash)
values ('OldSuite0001', 'Old suite room', '00000000-0000-0000-0000-0000000000a1', 'x'),
       ('OldAnon00001', 'Old anonymous room', '00000000-0000-0000-0000-0000000000d1', 'x');
select is(private.assign_suite_rooms('acme'), 1, 'only rooms of people signed in through the suite move');
select is((select organization from public.rooms where slug = 'OldAnon00001'), null, 'anonymous rooms stay open');

select * from finish();
rollback;
