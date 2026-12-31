-- Tests for correcting a home entered by hand: its fields, its link and a
-- confirmed last application day. All people and addresses are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000c0de1', 'erik.edit@example.com'),
	('00000000-0000-0000-0000-0000000c0de2', 'olle.other@example.com');
insert into public.household (id, name, created_by) values
	('00000000-0000-0000-0000-0000c0de9001', 'Rättar', '00000000-0000-0000-0000-0000000c0de1'),
	('00000000-0000-0000-0000-0000c0de9002', 'Andra', '00000000-0000-0000-0000-0000000c0de2');
update public.profile set household_id = '00000000-0000-0000-0000-0000c0de9001'
	where id = '00000000-0000-0000-0000-0000000c0de1';
update public.profile set household_id = '00000000-0000-0000-0000-0000c0de9002'
	where id = '00000000-0000-0000-0000-0000000c0de2';

insert into public.listing (id, household_id, address, rent_sek, closes_at, created_by) values
	('00000000-0000-0000-0000-0000c0de9111', '00000000-0000-0000-0000-0000c0de9001',
		'Rättgatan 1', 890, '2027-01-10', '00000000-0000-0000-0000-0000000c0de1'),
	('00000000-0000-0000-0000-0000c0de9112', '00000000-0000-0000-0000-0000c0de9001',
		'Hämtade gatan 2', 9000, '2027-01-10', null);
insert into public.listing_source (listing_id, household_id, source, external_id, url) values
	('00000000-0000-0000-0000-0000c0de9111', '00000000-0000-0000-0000-0000c0de9001',
		'manual', 'edit-m', 'https://example.com/fel'),
	('00000000-0000-0000-0000-0000c0de9111', '00000000-0000-0000-0000-0000c0de9001',
		'qasa', 'edit-q', 'https://example.com/qasa'),
	('00000000-0000-0000-0000-0000c0de9112', '00000000-0000-0000-0000-0000c0de9001',
		'qasa', 'edit-q2', 'https://example.com/qasa2');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0de1"}', false);
set role authenticated;

update public.listing set rent_sek = 8900
	where id in ('00000000-0000-0000-0000-0000c0de9111', '00000000-0000-0000-0000-0000c0de9112');
select test.assert(
	(select rent_sek = 8900 from public.listing where id = '00000000-0000-0000-0000-0000c0de9111')
	and (select rent_sek = 9000 from public.listing where id = '00000000-0000-0000-0000-0000c0de9112'),
	'a home entered by hand can be corrected, a fetched one cannot'
);

update public.listing_source set source = 'facebook', url = 'https://facebook.com/groups/1'
	where listing_id in ('00000000-0000-0000-0000-0000c0de9111', '00000000-0000-0000-0000-0000c0de9112');
select test.assert(
	(select count(*) = 1 from public.listing_source where url = 'https://facebook.com/groups/1')
	and (select count(*) = 2 from public.listing_source
		where source = 'qasa' and url like 'https://example.com/qasa%'),
	'only the entered link is corrected, never a fetched source'
);
select test.assert_raises(
	$$update public.listing_source set source = 'qasa' where url = 'https://facebook.com/groups/1'$$,
	'row-level security',
	'an entered link cannot pass for a fetched one'
);
select test.assert_raises(
	$$update public.listing_source set listing_id = '00000000-0000-0000-0000-0000c0de9112'
		where url = 'https://facebook.com/groups/1'$$,
	'permission denied',
	'a source cannot be moved to another home'
);

-- A day confirmed from the landlord's reply.
select public.set_listing_last_day('00000000-0000-0000-0000-0000c0de9111', '2027-01-12');
update public.listing set closes_at = '2027-01-15'
	where id = '00000000-0000-0000-0000-0000c0de9111';
select test.assert(
	(select closes_at = '2027-01-12' from public.listing
		where id = '00000000-0000-0000-0000-0000c0de9111'),
	'without its mark a confirmed day is held'
);
update public.listing set closes_at = null, closes_at_confirmed_at = null
	where id = '00000000-0000-0000-0000-0000c0de9111';
select test.assert(
	(select closes_at is null from public.listing
		where id = '00000000-0000-0000-0000-0000c0de9111'),
	'a confirmed day can be corrected together with its mark'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0de2"}', false);
set role authenticated;
update public.listing_source set url = 'https://example.com/annan';
update public.listing set rent_sek = 1;
reset role;
select test.assert(
	not exists (select 1 from public.listing_source
		where url = 'https://example.com/annan'
			and household_id = '00000000-0000-0000-0000-0000c0de9001')
	and not exists (select 1 from public.listing
		where rent_sek = 1 and household_id = '00000000-0000-0000-0000-0000c0de9001'),
	'another household changes nothing here'
);
select set_config('request.jwt.claims', '', false);
