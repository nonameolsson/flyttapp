-- Tests for the members' photos in the landlord summary (spec 7.5). Fia and
-- Gus share a household; Hal has one of his own. The photos are not real.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000f0701', 'fia.photo@example.com'),
	('00000000-0000-0000-0000-0000000f0702', 'gus.photo@example.com'),
	('00000000-0000-0000-0000-0000000f0703', 'hal.photo@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0703"}', false);
set role authenticated;
select public.create_household('Hals hushåll');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0701"}', false);
select public.create_household('Fias hushåll');
select public.invite_household_member('gus.photo@example.com');

-- A share link and a saved default from before photos existed.
insert into public.share_link (fields, expires_at)
values (array['names', 'employment'], now() + interval '1 day');
select token as oldtoken from public.share_link limit 1 \gset

insert into public.member_photo (user_id, photo)
values ('00000000-0000-0000-0000-0000000f0701', '/9j/FIA1');
insert into public.member_photo (user_id, photo)
values ('00000000-0000-0000-0000-0000000f0702', '/9j/GUS1');
select test.assert_raises(
	$$update public.member_photo set photo = 'PHN2Zz4='$$, 'check constraint', 'only a JPEG is kept'
);
select test.assert_raises(
	$$update public.member_photo set photo = '/9j/' || repeat('A', 400000)$$,
	'check constraint', 'a photo is small'
);
select test.assert_raises(
	$$insert into public.member_photo (user_id, photo)
		values ('00000000-0000-0000-0000-0000000f0703', '/9j/AAAA')$$,
	'row-level security', 'only for members of the own household'
);

select test.assert(
	public.preview_summary(array['photo']) -> 'members'
		= '[{"photo": "/9j/FIA1"}, {"photo": "/9j/GUS1"}]',
	'the summary has each member''s photo when chosen'
);
select test.assert(
	public.preview_summary(array['names', 'employment'])::text not like '%/9j/%',
	'and none when not chosen'
);

insert into public.share_link (fields, expires_at)
values (array['photo'], now() + interval '1 day');
select token as newtoken from public.share_link where fields = array['photo'] \gset

select set_config('request.jwt.claims', '{}', false);
reset role;
set role anon;
select test.assert(
	public.shared_summary(:'oldtoken')::text not like '%/9j/%',
	'a link from before shows no photo'
);
select test.assert(
	public.shared_summary(:'newtoken')::text like '%/9j/FIA1%',
	'a link with photos shows them'
);
select test.assert_raises(
	$$select * from public.member_photo$$, 'permission denied', 'nobody signed out reads the table'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0703"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.member_photo) = 0, 'another household sees no photos'
);
update public.member_photo set photo = '/9j/HAL1';
delete from public.member_photo;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0702"}', false);
select test.assert(
	(select array_agg(photo order by photo) from public.member_photo)
		= array['/9j/FIA1', '/9j/GUS1'],
	'nor changes or removes them'
);
select public.export_my_data()::jsonb as gus \gset
select test.assert(
	(:'gus'::jsonb) -> 'member_photo' = '{"photo": "/9j/GUS1", "in_use": true, "of_both": false}'
		and (:'gus'::jsonb)::text not like '%FIA1%',
	'the export holds the member''s own photo only'
);

-- One photo of both beside each member's own. Gus adds it.
insert into public.member_photo (user_id, photo, of_both)
values ('00000000-0000-0000-0000-0000000f0702', '/9j/BOTH', true);
select test.assert_raises(
	$$insert into public.member_photo (user_id, photo, of_both)
		values ('00000000-0000-0000-0000-0000000f0701', '/9j/MORE', true)$$,
	'member_photo_of_both_idx', 'one photo of both at most'
);
select test.assert(
	public.preview_summary(array['photo'])
		= '{"fields": ["photo"], "photo": "/9j/BOTH", "members": [{}, {}]}',
	'the summary has the photo of both once, and no other'
);
select test.assert(
	public.preview_summary(array['names'])::text not like '%/9j/%',
	'and not when photos are not chosen'
);
select test.assert(
	public.shared_summary(:'newtoken') ->> 'photo' = '/9j/BOTH', 'a link shows it too'
);
select test.assert(
	(public.export_my_data() -> 'photo_of_both' ->> 'photo') = '/9j/BOTH'
		and (public.export_my_data() -> 'member_photo' ->> 'photo') = '/9j/GUS1',
	'the export holds the member''s own and the photo of both'
);
update public.member_photo set in_use = false where of_both;
select test.assert(
	public.preview_summary(array['photo'])
		= '{"fields": ["photo"], "members": [{"photo": "/9j/FIA1"}, {"photo": "/9j/GUS1"}]}',
	'each has their own again when it is not in use'
);
delete from public.member_photo where of_both;

-- Whoever leaves is not left behind in the photo of both, whoever's it is.
begin;
update public.member_photo set of_both = true
	where user_id = '00000000-0000-0000-0000-0000000f0701';
select test.assert(public.leave_household() = 'left', 'Gus leaves');
reset role;
select test.assert(
	(select count(*) from public.member_photo) = 0, 'the photo of both goes when one leaves'
);
rollback;
begin;
update public.member_photo set of_both = true
	where user_id = '00000000-0000-0000-0000-0000000f0701';
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000f0702';
select test.assert(
	(select count(*) from public.member_photo) = 0, 'and when an account is deleted'
);
rollback;
set role authenticated;

-- A member who leaves takes the photo along.
select test.assert(public.leave_household() = 'left', 'Gus leaves');
reset role;
select test.assert(
	(select array_agg(photo) from public.member_photo) = array['/9j/FIA1'],
	'the photo of a member who left is gone'
);
delete from auth.users where id = '00000000-0000-0000-0000-0000000f0701';
select test.assert(
	(select count(*) from public.member_photo) = 0, 'and so is that of a deleted account'
);
