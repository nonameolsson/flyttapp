-- Invitations that wait and can be answered (spec 7.1).
--
-- 1. Supabase creates an invited person's account as it sends the email, so
--    they count as a member before they have opened it. household_waiting_members()
--    lets the household see who has not signed in yet.
-- 2. Someone who already has a household of their own could not be invited.
--    They now get an open invitation, which they accept or decline in the app;
--    accepting leaves their old household with the rules of leave_household().
--
-- Safe to apply while the current app runs: it adds functions, and
-- invite_household_member() can answer 'asked' where it used to raise
-- in_other_household. The current app then says that the invitation could not
-- be sent and takes the row back.

-- ---------------------------------------------------------------------------
-- Members who have not signed in yet
-- ---------------------------------------------------------------------------

-- sent_at is when the latest invitation email went out.
create function public.household_waiting_members()
returns table (user_id uuid, sent_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
	select p.id, coalesce(u.invited_at, u.created_at)
	from public.profile p
	join auth.users u on u.id = p.id
	where p.household_id = private.current_household_id()
		and u.last_sign_in_at is null
		and u.email_confirmed_at is null;
$$;

revoke all on function public.household_waiting_members() from public, anon;
grant execute on function public.household_waiting_members() to authenticated;

-- ---------------------------------------------------------------------------
-- Inviting someone who has a household
-- ---------------------------------------------------------------------------

-- Returns 'joined' when the person has an account without a household (added at
-- once), 'asked' when they have a household of their own (an open invitation
-- they answer in the app) and 'invited' when an email still has to be sent.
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

	if exists (
		select 1 from public.household_invitation where email = v_email and accepted_at is null
	) then
		raise exception 'already_invited' using errcode = 'P0001';
	end if;

	if private.household_seats_taken(v_household_id) >= 2 then
		raise exception 'household_full' using errcode = 'P0001';
	end if;

	if v_existing.id is not null and v_existing.household_id is null then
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
	return case when v_existing.id is null then 'invited' else 'asked' end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Answering an invitation
-- ---------------------------------------------------------------------------

-- The open invitation to the signed-in user's address (there is at most one),
-- and whether accepting it would delete a household they are alone in.
create function public.my_household_invitation()
returns table (id uuid, household_name text, invited_by_name text, deletes_household boolean)
language sql
stable
security definer
set search_path = ''
as $$
	select i.id, h.name, inviter.display_name,
		me.household_id is not null and not exists (
			select 1 from public.profile other
			where other.household_id = me.household_id and other.id <> me.id
		)
	from public.profile me
	join public.household_invitation i on i.email = me.email and i.accepted_at is null
	join public.household h on h.id = i.household_id
	left join public.profile inviter on inviter.id = i.invited_by
	where me.id = (select auth.uid()) and me.household_id is distinct from i.household_id;
$$;

revoke all on function public.my_household_invitation() from public, anon;
grant execute on function public.my_household_invitation() to authenticated;

-- Joins the inviting household. Someone who has a household leaves it first;
-- the last member must have agreed that it is deleted (last_member otherwise).
create function public.accept_household_invitation(
	p_id uuid,
	p_delete_household boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_me public.profile;
	v_household_id uuid;
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	select * into v_me from public.profile where id = v_user_id;

	-- The household first, as inviting does, then its invitation.
	select household_id into v_household_id from public.household_invitation
	where id = p_id and email = v_me.email and accepted_at is null;
	perform 1 from public.household where id = v_household_id for update;
	perform 1 from public.household_invitation
	where id = p_id and email = v_me.email and accepted_at is null
	for update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	if v_me.household_id = v_household_id then
		raise exception 'already_in_household' using errcode = 'P0001';
	end if;
	if (select count(*) from public.profile where household_id = v_household_id) >= 2 then
		raise exception 'household_full' using errcode = 'P0001';
	end if;

	if v_me.household_id is not null then
		perform public.leave_household(p_delete_household);
	end if;

	update public.profile set
		household_id = v_household_id,
		left_household_name = null,
		left_household_reason = null,
		left_household_at = null
		where id = v_user_id;
	update public.household_invitation set accepted_at = now() where id = p_id;
end;
$$;

revoke all on function public.accept_household_invitation(uuid, boolean) from public, anon;
grant execute on function public.accept_household_invitation(uuid, boolean) to authenticated;

create function public.decline_household_invitation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.household_invitation i
	using public.profile me
	where i.id = p_id and i.accepted_at is null
		and me.id = (select auth.uid()) and i.email = me.email;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
end;
$$;

revoke all on function public.decline_household_invitation(uuid) from public, anon;
grant execute on function public.decline_household_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: an open row for someone with an account waits for their answer
-- ---------------------------------------------------------------------------

create or replace function public.admin_invitations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	return coalesce((
		select jsonb_agg(to_jsonb(w) order by w.sent_at, w.email)
		from (
			select i.household_id, i.email,
				case when exists (select 1 from public.profile p where p.email = i.email)
					then 'asked' else 'invitation' end as kind,
				null::uuid as user_id,
				i.created_at as sent_at
			from public.household_invitation i
			where i.accepted_at is null
			union all
			select p.household_id, p.email, 'account', p.id,
				coalesce(u.invited_at, u.created_at)
			from public.profile p
			join auth.users u on u.id = p.id
			where p.household_id is not null
				and u.last_sign_in_at is null
				and u.email_confirmed_at is null
		) w
	), '[]'::jsonb);
end;
$$;
