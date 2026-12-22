-- Tests for the summary's contact details, household size and move-in date
-- (spec 7.5). Dee and Eli share a household. All people, numbers and dates are
-- made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000c0f01', 'dee.contact@example.com'),
	('00000000-0000-0000-0000-0000000c0f02', 'eli.contact@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0f01"}', false);
set role authenticated;
select public.create_household('Dees hushåll');
select public.invite_household_member('eli.contact@example.com');

update public.profile set phone = '0701234567' where id = auth.uid();
select test.assert_raises(
	$$update public.profile set phone = '070123-4567' where id = auth.uid()$$,
	'check constraint',
	'a number is stored without the hyphen'
);
select test.assert_raises(
	$$update public.profile set phone = '9001011234' where id = auth.uid()$$,
	'check constraint',
	'a number starts with 0 or a country code'
);
update public.user_preferences set target_move_in = '2027-03-01' where user_id = auth.uid();

-- A share link made with the groups from before.
insert into public.share_link (fields, expires_at)
values (array['names', 'employment'], now() + interval '1 day');
select token as token from public.share_link limit 1 \gset

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0f02"}', false);
update public.user_preferences set target_move_in = '2027-04-01' where user_id = auth.uid();
select test.assert(
	(select count(*) from public.profile where phone is not null) = 1,
	'the other member sees the number, and cannot be given one'
);
update public.profile set phone = '0700000000' where id <> auth.uid();
select test.assert(
	(select phone from public.profile where id <> auth.uid()) = '0701234567',
	'a member changes only their own contact details'
);

select public.preview_summary(array['names', 'contact', 'household_size', 'move_in'])::jsonb as s \gset
select test.assert(
	(:'s'::jsonb) -> 'adults' = '2' and (:'s'::jsonb) -> 'children' = '0',
	'adults start at the number of members'
);
select test.assert(
	(:'s'::jsonb) ->> 'move_in' = '2027-04-01',
	'the later move-in date counts'
);
select test.assert(
	(:'s'::jsonb) -> 'members' -> 0 ->> 'phone' = '0701234567'
		and not ((:'s'::jsonb) -> 'members' -> 0 ? 'email'),
	'the email is left out until the member chooses it'
);
update public.profile set share_email = true where id = auth.uid();
select test.assert(
	public.preview_summary(array['contact']) -> 'members' -> 1 ->> 'email' = 'eli.contact@example.com',
	'a chosen email is in the contact details'
);
update public.household set adults = 2, children = 1;
select test.assert(
	public.preview_summary(array['household_size']) -> 'children' = '1',
	'the household says how many children'
);
select test.assert_raises(
	$$update public.household set adults = 0$$, 'check constraint', 'at least one adult'
);
update public.household set summary_fields = array['contact', 'household_size', 'move_in'];

reset role;
set role anon;
select public.shared_summary(:'token')::jsonb as link \gset
select test.assert(
	not ((:'link'::jsonb) ?| array['adults', 'children', 'move_in'])
		and (:'link'::jsonb)::text not like '%0701234567%'
		and (:'link'::jsonb)::text not like '%example.com%',
	'a share link from before shows none of the new groups'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0f02"}', false);
set role authenticated;
select public.export_my_data()::jsonb as eli \gset
select test.assert(
	(:'eli'::jsonb) -> 'profile' -> 'share_email' = 'true'
		and (:'eli'::jsonb) -> 'profile' ? 'phone'
		and (:'eli'::jsonb) -> 'household' -> 'children' = '1'
		and (:'eli'::jsonb)::text not like '%0701234567%',
	'the export holds the member''s own contact details and the counts'
);

-- A member who leaves: the household counts its members again.
select test.assert(public.leave_household() = 'left', 'Eli leaves');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0f01"}', false);
select test.assert(
	(select adults is null and children = 1 from public.household)
		and public.preview_summary(array['household_size']) -> 'adults' = '1',
	'adults follow the members again'
);
reset role;
