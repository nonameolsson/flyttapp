-- Tests for application message templates (spec 7.6). Alice and Bob share a
-- household, Carol has her own. All names and texts here are made up.

\set ON_ERROR_STOP on
\set QUIET on

set role anon;
select test.assert_raises(
	'select * from public.message_template', 'permission denied', 'anon cannot read templates'
);
reset role;

-- Alice adds a template; Bob sees it and can change and delete it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.message_template (name, body_sv, body_en)
values ('Presentation', 'Hej! Vi heter {our_names} och söker {address}.', null);
select test.assert(
	(select created_by = auth.uid() and household_id = private.current_household_id()
		from public.message_template),
	'a template records the household and who wrote it'
);
select test.assert_raises(
	$$insert into public.message_template (name, body_sv, body_en) values ('Tom', '  ', null)$$,
	'check constraint',
	'a template needs a text in at least one language'
);
select test.assert_raises(
	$$insert into public.message_template (name, body_sv) values ('  ', 'Hej')$$,
	'check constraint',
	'a template needs a name'
);
select test.assert_raises(
	$$insert into public.message_template (name, body_en) values ('ID', 'My number is 19900101-1234')$$,
	'check constraint',
	'personal identity numbers are refused'
);
select test.assert_raises(
	$$insert into public.message_template (name, body_sv, created_by)
		values ('Fusk', 'Hej', '00000000-0000-0000-0000-00000000000b')$$,
	'permission denied',
	'a member cannot write a template as someone else'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert((select count(*) from public.message_template) = 1, 'Bob sees the household''s template');
update public.message_template set body_en = 'Hi! We are {our_names}.';
select test.assert(
	(select body_en = 'Hi! We are {our_names}.' and updated_at >= created_at from public.message_template),
	'Bob can add the English version'
);
reset role;

-- Carol, in another household, sees and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert((select count(*) from public.message_template) = 0, 'Carol sees no other household''s templates');
update public.message_template set name = 'Stulen';
delete from public.message_template;
reset role;
select test.assert(
	(select name = 'Presentation' from public.message_template),
	'Carol cannot change or delete another household''s template'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
delete from public.message_template;
select test.assert((select count(*) from public.message_template) = 0, 'Bob can delete a template');
reset role;
