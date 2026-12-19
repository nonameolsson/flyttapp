-- Households, members, per-user preferences and invitations (spec 3, 7.1, 8, 10).
--
-- Every table is scoped to the household with row-level security. Shared data
-- (listings, statuses, notes, finances) will hang off `household`; personal
-- settings live in `user_preferences`, one row per user.
--
-- Spec section 8 calls the member table `user`; it is `profile` here because
-- Supabase already owns `auth.users`.

-- Helpers that RLS policies call live in a schema the Data API does not expose.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.household (
	id uuid primary key default gen_random_uuid(),
	name text not null check (char_length(name) between 1 and 100),
	created_by uuid references auth.users (id) on delete set null,
	created_at timestamptz not null default now()
);

comment on table public.household is
	'One household per search. Listings, statuses, notes and finances are shared within it.';

create table public.profile (
	id uuid primary key references auth.users (id) on delete cascade,
	household_id uuid references public.household (id) on delete set null,
	email text not null,
	display_name text check (display_name is null or char_length(display_name) <= 100),
	language text not null default 'sv' check (language in ('sv', 'en')),
	created_at timestamptz not null default now()
);

comment on table public.profile is
	'A household member (spec section 8: user). Created automatically for every auth user.';

create index profile_household_id_idx on public.profile (household_id);

create table public.user_preferences (
	user_id uuid primary key references public.profile (id) on delete cascade,

	-- Slider weights per scoring factor, 0 = "don't care" to 10 = "really important" (spec 6).
	weight_price smallint not null default 5 check (weight_price between 0 and 10),
	weight_size smallint not null default 5 check (weight_size between 0 and 10),
	weight_freshness smallint not null default 5 check (weight_freshness between 0 and 10),
	weight_condition smallint not null default 5 check (weight_condition between 0 and 10),
	weight_outdoor smallint not null default 5 check (weight_outdoor between 0 and 10),
	weight_distance smallint not null default 5 check (weight_distance between 0 and 10),
	weight_move_in smallint not null default 5 check (weight_move_in between 0 and 10),
	-- Commute needs places (7.8), so it starts switched off.
	weight_commute smallint not null default 0 check (weight_commute between 0 and 10),

	-- Alerts (7.4).
	alert_threshold smallint not null default 70 check (alert_threshold between 0 and 100),
	quiet_hours_start time not null default '22:00',
	quiet_hours_end time not null default '07:00',
	time_zone text not null default 'Europe/Stockholm',

	-- Search criteria (4).
	target_move_in date,
	rent_min integer not null default 8000 check (rent_min >= 0),
	rent_max integer not null default 10000,
	over_budget_pct smallint not null default 10 check (over_budget_pct between 0 and 100),
	include_utilities boolean not null default true,
	radius_km numeric(5, 1) not null default 15 check (radius_km > 0 and radius_km <= 200),
	rooms_min smallint not null default 2 check (rooms_min between 1 and 20),
	rooms_max smallint not null default 4 check (rooms_max between 1 and 20),

	-- Reminders for saved listings (7.7).
	reminder_hours_before smallint[] not null default '{24,2}',
	reminder_saved_days smallint not null default 3 check (reminder_saved_days between 1 and 60),

	updated_at timestamptz not null default now(),

	check (rent_max >= rent_min),
	check (rooms_max >= rooms_min)
);

comment on table public.user_preferences is
	'Personal settings: slider weights, alert threshold, quiet hours and search criteria.';

create table public.household_invitation (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null references public.household (id) on delete cascade,
	email text not null check (email = lower(email) and position('@' in email) > 1),
	invited_by uuid references auth.users (id) on delete set null,
	created_at timestamptz not null default now(),
	accepted_at timestamptz
);

comment on table public.household_invitation is
	'An email address invited to a household. Accepted when that person''s account is created.';

create index household_invitation_household_id_idx on public.household_invitation (household_id);
-- An address can have only one open invitation at a time.
create unique index household_invitation_pending_email_idx
	on public.household_invitation (email)
	where accepted_at is null;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The household of the signed-in user, or null. Security definer so policies
-- on `profile` can call it without recursing into themselves.
create function private.current_household_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
	select household_id from public.profile where id = (select auth.uid());
$$;

revoke all on function private.current_household_id() from public;
grant execute on function private.current_household_id() to authenticated;

-- Number of members plus open invitations; a household holds at most two people.
create function private.household_seats_taken(p_household_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
	select
		(select count(*) from public.profile where household_id = p_household_id)::integer
		+ (select count(*) from public.household_invitation
			where household_id = p_household_id and accepted_at is null)::integer;
$$;

revoke all on function private.household_seats_taken(uuid) from public;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	new.updated_at := now();
	return new;
end;
$$;

create trigger user_preferences_set_updated_at
	before update on public.user_preferences
	for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Account lifecycle
-- ---------------------------------------------------------------------------

-- Every new auth user gets a profile and default preferences. If the address
-- has an open invitation, the user joins that household right away.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_email text := lower(coalesce(new.email, ''));
	v_invitation public.household_invitation;
begin
	select * into v_invitation
	from public.household_invitation
	where email = v_email and accepted_at is null
	order by created_at desc
	limit 1
	for update;

	insert into public.profile (id, email, household_id)
	values (new.id, v_email, v_invitation.household_id);

	insert into public.user_preferences (user_id) values (new.id);

	if v_invitation.id is not null then
		update public.household_invitation set accepted_at = now() where id = v_invitation.id;
	end if;

	return new;
end;
$$;

revoke all on function private.handle_new_user() from public;

create trigger on_auth_user_created
	after insert on auth.users
	for each row execute function private.handle_new_user();

create function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	update public.profile set email = lower(coalesce(new.email, '')) where id = new.id;
	return new;
end;
$$;

revoke all on function private.handle_user_email_change() from public;

create trigger on_auth_user_email_changed
	after update of email on auth.users
	for each row
	when (old.email is distinct from new.email)
	execute function private.handle_user_email_change();

-- ---------------------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------------------

-- Creates a household for the signed-in user, who must not belong to one yet.
create function public.create_household(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_name text := btrim(coalesce(p_name, ''));
	v_household_id uuid;
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	if v_name = '' then
		raise exception 'name_required' using errcode = '22023';
	end if;

	perform 1 from public.profile where id = v_user_id and household_id is null for update;
	if not found then
		raise exception 'already_in_household' using errcode = 'P0001';
	end if;

	insert into public.household (name, created_by)
	values (v_name, v_user_id)
	returning id into v_household_id;

	update public.profile set household_id = v_household_id where id = v_user_id;

	return v_household_id;
end;
$$;

revoke all on function public.create_household(text) from public, anon;
grant execute on function public.create_household(text) to authenticated;

-- Invites an email address to the signed-in user's household.
-- Returns 'joined' when that person already has an account (they are added at
-- once) and 'invited' when an invitation email still has to be sent.
create function public.invite_household_member(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_email text := lower(btrim(coalesce(p_email, '')));
	v_household_id uuid;
	v_existing public.profile;
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
		raise exception 'invalid_email' using errcode = '22023';
	end if;

	select household_id into v_household_id from public.profile where id = v_user_id;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;

	-- Serialise invitations per household so two at once cannot overfill it.
	perform 1 from public.household where id = v_household_id for update;

	select * into v_existing from public.profile where email = v_email;

	if v_existing.id = v_user_id or v_existing.household_id = v_household_id then
		raise exception 'already_member' using errcode = 'P0001';
	end if;

	if v_existing.household_id is not null then
		raise exception 'in_other_household' using errcode = 'P0001';
	end if;

	if exists (
		select 1 from public.household_invitation where email = v_email and accepted_at is null
	) then
		raise exception 'already_invited' using errcode = 'P0001';
	end if;

	if private.household_seats_taken(v_household_id) >= 2 then
		raise exception 'household_full' using errcode = 'P0001';
	end if;

	if v_existing.id is not null then
		update public.profile set household_id = v_household_id where id = v_existing.id;
		insert into public.household_invitation (household_id, email, invited_by, accepted_at)
		values (v_household_id, v_email, v_user_id, now());
		return 'joined';
	end if;

	insert into public.household_invitation (household_id, email, invited_by)
	values (v_household_id, v_email, v_user_id);
	return 'invited';
end;
$$;

revoke all on function public.invite_household_member(text) from public, anon;
grant execute on function public.invite_household_member(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.household enable row level security;
alter table public.profile enable row level security;
alter table public.user_preferences enable row level security;
alter table public.household_invitation enable row level security;

revoke all on public.household, public.profile, public.user_preferences,
	public.household_invitation from anon, authenticated;

-- household: members read it and may rename it. Created only through create_household().
grant select, update (name) on public.household to authenticated;

create policy "Members can read their household"
	on public.household for select to authenticated
	using (id = (select private.current_household_id()));

create policy "Members can rename their household"
	on public.household for update to authenticated
	using (id = (select private.current_household_id()))
	with check (id = (select private.current_household_id()));

-- profile: you see yourself and the other member; you edit only your own name and language.
grant select, update (display_name, language) on public.profile to authenticated;

create policy "Users can read themselves and their household"
	on public.profile for select to authenticated
	using (
		id = (select auth.uid())
		or household_id = (select private.current_household_id())
	);

create policy "Users can update their own profile"
	on public.profile for update to authenticated
	using (id = (select auth.uid()))
	with check (id = (select auth.uid()));

-- user_preferences: personal, so only the owner reads or changes them.
grant select, update on public.user_preferences to authenticated;

create policy "Users can read their own preferences"
	on public.user_preferences for select to authenticated
	using (user_id = (select auth.uid()));

create policy "Users can update their own preferences"
	on public.user_preferences for update to authenticated
	using (user_id = (select auth.uid()))
	with check (user_id = (select auth.uid()));

-- household_invitation: members see their household's invitations and can cancel open ones.
-- Created only through invite_household_member().
grant select, delete on public.household_invitation to authenticated;

create policy "Members can read their household's invitations"
	on public.household_invitation for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can cancel open invitations"
	on public.household_invitation for delete to authenticated
	using (
		household_id = (select private.current_household_id())
		and accepted_at is null
	);
