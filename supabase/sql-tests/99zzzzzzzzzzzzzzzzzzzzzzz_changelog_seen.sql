-- Tests for the newest changelog entry a member has seen (spec 7.16). Uses its
-- own made-up people so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000007161', 'nora.nyheter@example.com'),
	('00000000-0000-0000-0000-000000007162', 'otto.nyheter@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007161"}', false);
set role authenticated;
select public.create_household('Noras hushåll');
select public.invite_household_member('otto.nyheter@example.com');
update public.profile set changelog_seen = '2026-12-20-nyheter-i-appen' where id = auth.uid();
reset role;
select test.assert(
	(select changelog_seen = '2026-12-20-nyheter-i-appen'
		from public.profile where id = '00000000-0000-0000-0000-000000007161'),
	'a member saves what they have seen of the changelog'
);
select test.assert(
	(select p.changelog_seen is null and p.household_id = n.household_id
		from public.profile p, public.profile n
		where p.id = '00000000-0000-0000-0000-000000007162'
			and n.id = '00000000-0000-0000-0000-000000007161'),
	'the other member of the household keeps their own mark'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007162"}', false);
set role authenticated;
update public.profile set changelog_seen = 'x' where id = '00000000-0000-0000-0000-000000007161';
reset role;
select test.assert(
	(select changelog_seen = '2026-12-20-nyheter-i-appen'
		from public.profile where id = '00000000-0000-0000-0000-000000007161'),
	'a member cannot change what the other member has seen'
);
