-- Finances and the landlord summary (spec 7.5, 10).
--
-- Each household member has one finance profile: employment, monthly income
-- before tax, savings and a few optional facts. Both members can read and edit
-- both profiles, like the rest of the household's data. The household's short
-- introduction for landlords lives on `household`.
--
-- A landlord sees only what the household chooses: the summary is built by
-- private.summary_payload() from a list of field groups, both for the in-app
-- preview and for a share link. A share link holds a long random token, the
-- chosen fields, the rent to compare with and a language; it expires (7 days
-- by default, at most 90) and can be revoked. Anyone with the token calls
-- public.shared_summary(), which returns null once the link has expired or
-- been revoked, and logs each view (time and kind only, no IP address).
--
-- Never stored: personal identity numbers, bank details, ID copies or
-- payslips. Text fields refuse anything shaped like a personal identity number.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- True when the text holds something written like a Swedish personal identity
-- number (YYMMDD-XXXX or YYYYMMDD-XXXX, also with + or a co-ordination day).
-- The separator is required, so phone numbers and amounts pass.
create function private.has_personnummer(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
	select coalesce(
		p_text ~ '(^|[^0-9])((19|20)?[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01]|[6-8][0-9]|9[01])[-+][0-9]{4})([^0-9]|$)',
		false
	);
$$;

revoke all on function private.has_personnummer(text) from public;
-- Check constraints call it as the member who writes.
grant execute on function private.has_personnummer(text) to authenticated;

-- True when the user belongs to the signed-in user's household.
create function private.is_household_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1 from public.profile
		where id = p_user_id and household_id = private.current_household_id()
	);
$$;

revoke all on function private.is_household_member(uuid) from public;
grant execute on function private.is_household_member(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

alter table public.household
	add column summary_intro text
		check (char_length(summary_intro) <= 1500 and not private.has_personnummer(summary_intro));

comment on column public.household.summary_intro is
	'A short introduction of the household for landlords (spec 7.5).';

create table public.finance_profile (
	user_id uuid primary key references public.profile (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	employer text check (char_length(employer) <= 200),
	position text check (char_length(position) <= 200),
	employment_type text check (employment_type in (
		'permanent', 'probationary', 'fixed_term', 'hourly', 'self_employed', 'student',
		'retired', 'other'
	)),
	employment_start date,
	-- Before tax, in SEK.
	monthly_income integer check (monthly_income between 0 and 10000000),
	-- Total savings in SEK. The summary can show it as a range instead.
	savings integer check (savings between 0 and 1000000000),
	-- Current housing and landlord, free text.
	current_housing text check (char_length(current_housing) <= 500),
	-- References (e.g. a previous landlord or employer), free text.
	reference_info text check (char_length(reference_info) <= 1000),
	pets text check (char_length(pets) <= 200),
	smoking boolean,
	updated_by uuid default auth.uid() references auth.users (id) on delete set null,
	updated_at timestamptz not null default now(),

	check (not private.has_personnummer(
		concat_ws(' ', employer, position, current_housing, reference_info, pets)
	))
);

comment on table public.finance_profile is
	'Employment, income and savings of a household member (spec 7.5). No identity numbers or bank details.';

create index finance_profile_household_id_idx on public.finance_profile (household_id);

-- Records who changed a profile last and when.
create function private.touch_finance_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	new.updated_at := now();
	new.updated_by := (select auth.uid());
	return new;
end;
$$;

revoke all on function private.touch_finance_profile() from public;

create trigger finance_profile_touch
	before insert or update on public.finance_profile
	for each row execute function private.touch_finance_profile();

create table public.share_link (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- 64 hex characters from two random UUIDs: 244 random bits.
	token text not null unique
		default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
	-- Who the link is for, e.g. a landlord's name; optional.
	label text check (char_length(label) <= 100),
	-- The field groups the landlord sees.
	fields text[] not null check (
		cardinality(fields) between 1 and 10
		and fields <@ array[
			'names', 'employment', 'income', 'ratio', 'savings', 'savings_range',
			'housing', 'references', 'pets_smoking', 'intro'
		]
		and not fields @> array['savings', 'savings_range']
	),
	-- The rent the rent-to-income ratio is computed for.
	rent_sek integer check (rent_sek between 1 and 1000000),
	language text not null default 'sv' check (language in ('sv', 'en')),
	created_by uuid default auth.uid() references auth.users (id) on delete set null,
	created_at timestamptz not null default now(),
	expires_at timestamptz not null,
	revoked_at timestamptz
);

comment on table public.share_link is
	'A link that shows a landlord the chosen parts of the household''s summary until it expires or is revoked (spec 7.5).';

create index share_link_household_id_idx on public.share_link (household_id, created_at desc);

create table public.share_link_view (
	id bigint generated always as identity primary key,
	share_link_id uuid not null references public.share_link (id) on delete cascade,
	household_id uuid not null references public.household (id) on delete cascade,
	kind text not null default 'page' check (kind in ('page', 'pdf')),
	viewed_at timestamptz not null default now()
);

comment on table public.share_link_view is
	'Each time a share link was opened (spec 10: views are logged). Time and kind only.';

create index share_link_view_link_idx on public.share_link_view (share_link_id, viewed_at desc);
create index share_link_view_household_idx on public.share_link_view (household_id);

-- ---------------------------------------------------------------------------
-- The summary
-- ---------------------------------------------------------------------------

-- Savings as a range [low, high] (high null: "and above"), for households that
-- prefer not to show the exact amount.
create function private.savings_band(p_amount bigint)
returns jsonb
language sql
immutable
set search_path = ''
as $$
	select case
		when p_amount is null then null
		when p_amount < 25000 then '[0, 25000]'
		when p_amount < 50000 then '[25000, 50000]'
		when p_amount < 100000 then '[50000, 100000]'
		when p_amount < 250000 then '[100000, 250000]'
		when p_amount < 500000 then '[250000, 500000]'
		when p_amount < 1000000 then '[500000, 1000000]'
		else '[1000000, null]'
	end::jsonb;
$$;

revoke all on function private.savings_band(bigint) from public;

-- The household's summary limited to the chosen field groups. Fields that were
-- not chosen are never read into the result, so a share link cannot leak them.
-- Members come in the order they joined; a member without a name or a finance
-- profile is still listed (as an empty object) so the count is right.
create function private.summary_payload(p_household_id uuid, p_fields text[], p_rent integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	with members as (
		select p.display_name, p.created_at, f.*
		from public.profile p
		left join public.finance_profile f on f.user_id = p.id
		where p.household_id = p_household_id
	),
	totals as (
		select sum(monthly_income) as income, sum(savings) as savings from members
	)
	select jsonb_strip_nulls(jsonb_build_object(
		'fields', to_jsonb(p_fields),
		'household', case when 'names' = any(p_fields) then h.name end,
		'introduction', case when 'intro' = any(p_fields) then nullif(btrim(h.summary_intro), '') end,
		'combined_income', case when 'income' = any(p_fields) then t.income end,
		'rent_sek', case when 'ratio' = any(p_fields) then p_rent end,
		'rent_to_income', case
			when 'ratio' = any(p_fields) and p_rent is not null and t.income > 0
			then round(p_rent::numeric / t.income, 4)
		end,
		'combined_savings', case when 'savings' = any(p_fields) then t.savings end,
		'combined_savings_band', case
			when 'savings_range' = any(p_fields) then private.savings_band(t.savings)
		end,
		'members', coalesce((
			select jsonb_agg(jsonb_build_object(
				'name', case when 'names' = any(p_fields) then nullif(btrim(m.display_name), '') end,
				'employer', case when 'employment' = any(p_fields) then m.employer end,
				'position', case when 'employment' = any(p_fields) then m.position end,
				'employment_type', case when 'employment' = any(p_fields) then m.employment_type end,
				'employment_start', case when 'employment' = any(p_fields) then m.employment_start end,
				'monthly_income', case when 'income' = any(p_fields) then m.monthly_income end,
				'savings', case when 'savings' = any(p_fields) then m.savings end,
				'savings_band', case
					when 'savings_range' = any(p_fields) then private.savings_band(m.savings)
				end,
				'current_housing', case when 'housing' = any(p_fields) then m.current_housing end,
				'reference_info', case when 'references' = any(p_fields) then m.reference_info end,
				'pets', case when 'pets_smoking' = any(p_fields) then m.pets end,
				'smoking', case when 'pets_smoking' = any(p_fields) then m.smoking end
			) order by m.created_at)
			from members m
		), '[]'::jsonb)
	))
	from public.household h, totals t
	where h.id = p_household_id;
$$;

revoke all on function private.summary_payload(uuid, text[], integer) from public;

-- The signed-in member's own summary, for the preview and the PDF.
create function public.preview_summary(p_fields text[], p_rent integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;
	return private.summary_payload(v_household_id, coalesce(p_fields, '{}'), p_rent);
end;
$$;

revoke all on function public.preview_summary(text[], integer) from public, anon;
grant execute on function public.preview_summary(text[], integer) to authenticated;

-- The summary behind a share link, for anyone holding the token. Returns null
-- when the token is unknown, expired or revoked. Logs the view, unless a
-- member of the household opens their own link.
create function public.shared_summary(p_token text, p_kind text default 'page')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_link public.share_link;
begin
	if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
		return null;
	end if;

	select * into v_link
	from public.share_link
	where token = p_token and revoked_at is null and expires_at > now();
	if not found then
		return null;
	end if;

	if private.current_household_id() is distinct from v_link.household_id then
		insert into public.share_link_view (share_link_id, household_id, kind)
		values (v_link.id, v_link.household_id, case when p_kind = 'pdf' then 'pdf' else 'page' end);
	end if;

	return private.summary_payload(v_link.household_id, v_link.fields, v_link.rent_sek)
		|| jsonb_build_object('language', v_link.language, 'expires_at', v_link.expires_at);
end;
$$;

revoke all on function public.shared_summary(text, text) from public;
grant execute on function public.shared_summary(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

grant update (summary_intro) on public.household to authenticated;

alter table public.finance_profile enable row level security;
alter table public.share_link enable row level security;
alter table public.share_link_view enable row level security;

revoke all on public.finance_profile, public.share_link, public.share_link_view
	from anon, authenticated;

-- finance_profile: shared within the household, so either member can fill in
-- and correct both profiles, or clear one.
grant select, delete on public.finance_profile to authenticated;
grant insert (
	user_id, employer, position, employment_type, employment_start, monthly_income, savings,
	current_housing, reference_info, pets, smoking
) on public.finance_profile to authenticated;
grant update (
	employer, position, employment_type, employment_start, monthly_income, savings,
	current_housing, reference_info, pets, smoking
) on public.finance_profile to authenticated;

create policy "Members can read their household's finances"
	on public.finance_profile for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add finances for their household's members"
	on public.finance_profile for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and private.is_household_member(user_id)
	);

create policy "Members can change their household's finances"
	on public.finance_profile for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can clear their household's finances"
	on public.finance_profile for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- share_link: members create links (valid for at most 90 days), see them,
-- revoke them and delete them. A revoked link cannot be brought back.
grant select, delete on public.share_link to authenticated;
grant insert (label, fields, rent_sek, language, expires_at) on public.share_link to authenticated;
grant update (revoked_at) on public.share_link to authenticated;

create policy "Members can read their household's share links"
	on public.share_link for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can create share links"
	on public.share_link for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and created_by = (select auth.uid())
		and expires_at > now()
		and expires_at <= now() + interval '90 days'
	);

create policy "Members can revoke share links"
	on public.share_link for update to authenticated
	using (
		household_id = (select private.current_household_id())
		and revoked_at is null
	)
	with check (
		household_id = (select private.current_household_id())
		and revoked_at is not null
	);

create policy "Members can delete share links"
	on public.share_link for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- share_link_view: written only by shared_summary(); members read their own.
grant select on public.share_link_view to authenticated;

create policy "Members can read views of their household's links"
	on public.share_link_view for select to authenticated
	using (household_id = (select private.current_household_id()));
