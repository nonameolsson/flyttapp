-- Tests for the household's guarantor in the landlord summary (spec 7.5,
-- issue #255). Gia and Hal share a household; Ida has one of her own. All
-- people are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000b0c01', 'gia.guarantor@example.com'),
	('00000000-0000-0000-0000-0000000b0c02', 'hal.guarantor@example.com'),
	('00000000-0000-0000-0000-0000000b0c03', 'ida.guarantor@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0c03"}', false);
set role authenticated;
select public.create_household('Idas hushåll');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0c01"}', false);
select public.create_household('Gias hushåll');
select public.invite_household_member('hal.guarantor@example.com');

select test.assert(
	not (select has_guarantor from public.household),
	'a household has no guarantor until it says so'
);
select test.assert(
	not (public.preview_summary(array['names', 'guarantor']) ? 'guarantor'),
	'a chosen group says nothing without a guarantor'
);

update public.household set has_guarantor = true;
select test.assert(
	public.preview_summary(array['guarantor']) -> 'guarantor' = 'true',
	'the summary says it when it is chosen'
);
select test.assert(
	not (public.preview_summary(array['names', 'income', 'ratio'], 9000) ? 'guarantor'),
	'and not when it is not chosen'
);
update public.household set summary_fields = array['names', 'guarantor'];

insert into public.share_link (fields, expires_at)
values (array['names'], now() + interval '1 day');
select token as without from public.share_link limit 1 \gset
insert into public.share_link (fields, expires_at)
values (array['names', 'guarantor'], now() + interval '1 day');
select token as including from public.share_link where 'guarantor' = any(fields) \gset

select test.assert(
	public.export_my_data() -> 'household' -> 'has_guarantor' = 'true',
	'the export holds the answer'
);

-- Another household's answer is its own.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0c03"}', false);
update public.household set has_guarantor = false;
select test.assert(
	(select count(*) from public.household) = 1,
	'a member sees only their own household'
);

reset role;
set role anon;
select test.assert(
	not (public.shared_summary(:'without') ? 'guarantor'),
	'a link made without it does not tell the landlord'
);
select test.assert(
	public.shared_summary(:'including') -> 'guarantor' = 'true',
	'a link made with it does, whatever another household answers'
);
reset role;

-- A member who leaves may take the guarantor along.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0c02"}', false);
set role authenticated;
select test.assert(public.leave_household() = 'left', 'Hal leaves');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0c01"}', false);
select test.assert(
	not (select has_guarantor from public.household),
	'the answer starts over when a member leaves'
);
select test.assert(
	(select summary_fields from public.household) = array['names'],
	'and so does the choice to show it'
);
update public.household set has_guarantor = true;
select test.assert(
	not (public.shared_summary(:'including') ? 'guarantor'),
	'a later guarantor does not show in an older link'
);
reset role;
