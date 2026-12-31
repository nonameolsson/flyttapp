-- Tests for what the hourly run reads ahead for the feed's furniture estimate (spec 7.21).
-- Kit and Moa have a household each. Made-up people, homes and addresses.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e8000a01', 'kit.estimate@example.com'),
	('00000000-0000-0000-0000-0000e8000a03', 'moa.estimate@example.com');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e8000a03"}', false);
select public.create_household('Moas hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e8000a01"}', false);
select public.create_household('Kits hushåll');

select test.assert_raises('select public.pending_plan_readings()', 'permission denied', 'members cannot list plans to read');
select test.assert_raises('select public.plans_without_ratio(5)', 'permission denied', 'nor plans without a shape');
select test.assert_raises($$select public.set_plan_ratio('p', 1)$$, 'permission denied', 'nor set one for everyone');
reset role;

insert into public.listing (id, household_id, address, type)
select ('00000000-0000-0000-0000-0000e8000b0' || n)::uuid,
	(select household_id from public.profile where id = ('00000000-0000-0000-0000-0000e8000a0' || owner)::uuid),
	'Påhittade gatan ' || n, 'apartment'
from (values (1, 1), (2, 1), (3, 3)) homes (n, owner);
insert into public.listing_source (listing_id, household_id, source, external_id, url, raw_payload)
select l.id, l.household_id, 'qasa', l.id::text, 'https://example.com/' || l.id,
	'{"floorPlans":["https://example.com/e.png","http://example.com/insecure.png",7]}'
from public.listing l
where l.id in ('00000000-0000-0000-0000-0000e8000b01', '00000000-0000-0000-0000-0000e8000b03');

/* What the run is given for a member. */
create function pg_temp.homes(p_user text) returns jsonb language sql as $$
	select coalesce((
		select r -> 'listings' from jsonb_array_elements(public.pending_plan_readings()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-0000e8000a0' || p_user
	), '[]');
$$;

select test.assert(pg_temp.homes('1') = '[]', 'nothing is read for a household without furniture');
insert into public.furniture (household_id, name, width_cm, depth_cm, coming)
select household_id, 'Säng', 140, 200, false from public.profile where id = '00000000-0000-0000-0000-0000e8000a01';
select test.assert(pg_temp.homes('1') = '[]', 'nor when none of it comes along');
update public.furniture set coming = true
where household_id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000e8000a01');
select test.assert(
	jsonb_array_length(pg_temp.homes('1')) = 1
		and pg_temp.homes('1') #> '{0,plans}' = '[{"url":"https://example.com/e.png","known":false}]'
		and pg_temp.homes('1') #>> '{0,saved}' = 'false',
	'a home with a plan is listed, one without is not'
);
select test.assert(pg_temp.homes('3') = '[]', 'another household is not');

insert into public.listing_status (listing_id, household_id, status, changed_by)
select id, household_id, 'saved', '00000000-0000-0000-0000-0000e8000a01' from public.listing
where id = '00000000-0000-0000-0000-0000e8000b01';
select test.assert(pg_temp.homes('1') #>> '{0,saved}' = 'true', 'a saved home says so');
update public.listing set removed_at = now() where id = '00000000-0000-0000-0000-0000e8000b01';
select test.assert(pg_temp.homes('1') = '[]', 'a home that is gone is left out');
update public.listing set removed_at = null where id = '00000000-0000-0000-0000-0000e8000b01';
update public.user_preferences set alerts_paused = true where user_id = '00000000-0000-0000-0000-0000e8000a01';
select test.assert(pg_temp.homes('1') = '[]', 'nothing is read once the search is over');
update public.user_preferences set alerts_paused = false where user_id = '00000000-0000-0000-0000-0000e8000a01';

-- While it is read, after two failures, and once it is read.
select public.claim_plan_reading('00000000-0000-0000-0000-0000e8000b01', 'https://example.com/e.png');
select test.assert(pg_temp.homes('1') = '[]', 'a plan on its way is not listed');
update public.plan_reading set failed = true where plan_url = 'https://example.com/e.png';
select test.assert(jsonb_array_length(pg_temp.homes('1')) = 1, 'a failed one is tried again');
update public.plan_reading set attempts = 2 where plan_url = 'https://example.com/e.png';
select test.assert(pg_temp.homes('1') = '[]', 'but the third try is the member''s');
update public.plan_reading set failed = false,
	reading = '{"kind":"flat","furniture":[],"wardrobes":[],"windows":[],"north":null}'
where plan_url = 'https://example.com/e.png';
select test.assert(pg_temp.homes('1') = '[]', 'a plan that is read is not read again');
insert into public.furniture (household_id, name, width_cm, depth_cm)
select household_id, 'Soffa', 220, 95 from public.profile where id = '00000000-0000-0000-0000-0000e8000a03';
select test.assert(
	pg_temp.homes('3') #>> '{0,plans,0,known}' = 'true', 'the other household can take that reading over'
);

-- The shape of drawings from before it was kept.
insert into public.plan_scale (listing_id, plan_url, household_id, ax, ay, bx, "by", length_cm)
select id, 'https://example.com/e.png', household_id, 0, 0, 1, 0, 800 from public.listing
where id = '00000000-0000-0000-0000-0000e8000b03';
select test.assert(
	(select count(*) = 1 from public.plans_without_ratio(50) url where url = 'https://example.com/e.png'),
	'a drawing without a shape is listed once'
);
select public.set_plan_ratio('https://example.com/e.png', 1.5);
select test.assert(
	(select ratio = 1.5 from public.plan_scale where plan_url = 'https://example.com/e.png')
		and (select reading ->> 'ratio' = '1.5' and reading ? 'kind' from public.plan_reading
			where plan_url = 'https://example.com/e.png'),
	'the scale and the reading get it'
);
select public.set_plan_ratio('https://example.com/e.png', 9);
select test.assert(
	(select ratio = 1.5 from public.plan_scale where plan_url = 'https://example.com/e.png'),
	'a shape that is known stays'
);
select test.assert(
	(select count(*) = 0 from public.plans_without_ratio(50) url where url = 'https://example.com/e.png'),
	'and is not looked up again'
);

insert into public.job_run (run_id, stage, started_at, finished_at, counts)
values (gen_random_uuid(), 'plan_readings', now(), now(), '{}');
