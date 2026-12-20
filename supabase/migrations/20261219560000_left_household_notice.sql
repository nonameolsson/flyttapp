-- Telling people when someone is removed or leaves the household (spec 7.1).
--
-- The person who was removed, who left, or whose household was deleted lands
-- on /onboarding afterwards. Their profile now remembers which household it
-- was, why they are no longer in it and when, so that page can say so. Who
-- removed them is not kept. The columns are cleared when they create or join
-- a household.
--
-- The member who stays is told when the other member leaves, through a new
-- in-app notification kind, member_left. The app writes it after
-- leave_household(), in the stayer's language (src/lib/server/household.ts).
--
-- Safe to apply while the current app runs: nullable columns, a wider check
-- constraint and new function bodies with the same signatures. The old
-- two-argument private.detach_member() is replaced by one that also takes the
-- reason.

alter table public.profile
	add column left_household_name text,
	add column left_household_reason text
		check (left_household_reason in ('removed', 'left', 'deleted')),
	add column left_household_at timestamptz;

comment on column public.profile.left_household_reason is
	'Why the member is no longer in left_household_name: removed, left, or deleted (spec 7.1).';

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left'
		)
	);

-- ---------------------------------------------------------------------------
-- Leaving and removing
-- ---------------------------------------------------------------------------

-- Takes a member out of a household and notes why. Callers check who may do
-- this.
create function private.detach_member(p_user_id uuid, p_household_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.finance_profile where user_id = p_user_id;
	delete from public.housing_queue where user_id = p_user_id and household_id = p_household_id;
	delete from public.alert a
		using public.listing l
		where a.listing_id = l.id and a.user_id = p_user_id and l.household_id = p_household_id;
	delete from public.reminder r
		using public.listing l
		where r.listing_id = l.id and r.user_id = p_user_id and l.household_id = p_household_id;
	update public.profile set
		household_id = null,
		left_household_name = (select name from public.household where id = p_household_id),
		left_household_reason = p_reason,
		left_household_at = now()
		where id = p_user_id and household_id = p_household_id;
end;
$$;

revoke all on function private.detach_member(uuid, uuid, text) from public;

create or replace function public.remove_household_member(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_household_id uuid;
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	select household_id into v_household_id from public.profile where id = v_user_id;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;

	if p_user_id = v_user_id then
		raise exception 'cannot_remove_self' using errcode = 'P0001';
	end if;

	-- Serialise membership changes per household.
	perform 1 from public.household where id = v_household_id for update;

	if not exists (
		select 1 from public.profile where id = p_user_id and household_id = v_household_id
	) then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	perform private.detach_member(p_user_id, v_household_id, 'removed');
end;
$$;

create or replace function public.leave_household(p_delete_household boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_household_id uuid;
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	select household_id into v_household_id from public.profile where id = v_user_id;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;

	perform 1 from public.household where id = v_household_id for update;

	if exists (
		select 1 from public.profile where household_id = v_household_id and id <> v_user_id
	) then
		perform private.detach_member(v_user_id, v_household_id, 'left');
		return 'left';
	end if;

	-- The last member: leaving deletes the household, but only when asked for,
	-- so a member who thought someone else was still there loses nothing.
	if not coalesce(p_delete_household, false) then
		raise exception 'last_member' using errcode = 'P0001';
	end if;

	perform private.detach_member(v_user_id, v_household_id, 'deleted');
	-- Listings, statuses, notes, areas, templates, share links and open
	-- invitations go with it (on delete cascade).
	delete from public.household where id = v_household_id;
	return 'deleted';
end;
$$;

drop function private.detach_member(uuid, uuid);

-- ---------------------------------------------------------------------------
-- Creating and joining clear the note
-- ---------------------------------------------------------------------------

create or replace function public.create_household(p_name text)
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

	update public.profile set
		household_id = v_household_id,
		left_household_name = null,
		left_household_reason = null,
		left_household_at = null
		where id = v_user_id;

	return v_household_id;
end;
$$;

create or replace function public.invite_household_member(p_email text)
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
		update public.profile set
			household_id = v_household_id,
			left_household_name = null,
			left_household_reason = null,
			left_household_at = null
			where id = v_existing.id;
		insert into public.household_invitation (household_id, email, invited_by, accepted_at)
		values (v_household_id, v_email, v_user_id, now());
		return 'joined';
	end if;

	insert into public.household_invitation (household_id, email, invited_by)
	values (v_household_id, v_email, v_user_id);
	return 'invited';
end;
$$;

create or replace function public.admin_create_household(p_name text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_name text := btrim(coalesce(p_name, ''));
	v_email text := lower(btrim(coalesce(p_email, '')));
	v_existing public.profile;
	v_household_id uuid;
begin
	perform private.require_admin();

	if v_name = '' or char_length(v_name) > 100 then
		raise exception 'name_required' using errcode = '22023';
	end if;
	if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
		raise exception 'invalid_email' using errcode = '22023';
	end if;

	select * into v_existing from public.profile where email = v_email;
	if v_existing.household_id is not null then
		raise exception 'in_other_household' using errcode = 'P0001';
	end if;
	if exists (
		select 1 from public.household_invitation where email = v_email and accepted_at is null
	) then
		raise exception 'already_invited' using errcode = 'P0001';
	end if;

	insert into public.household (name, created_by)
	values (v_name, (select auth.uid()))
	returning id into v_household_id;

	if v_existing.id is not null then
		update public.profile set
			household_id = v_household_id,
			left_household_name = null,
			left_household_reason = null,
			left_household_at = null
			where id = v_existing.id;
		insert into public.household_invitation (household_id, email, invited_by, accepted_at)
		values (v_household_id, v_email, (select auth.uid()), now());
		return jsonb_build_object('household_id', v_household_id, 'result', 'joined');
	end if;

	insert into public.household_invitation (household_id, email, invited_by)
	values (v_household_id, v_email, (select auth.uid()));
	return jsonb_build_object('household_id', v_household_id, 'result', 'invited');
end;
$$;
