-- Removing a member and leaving a household (spec 7.1).
--
-- A member can remove the other member, or leave the household themselves.
-- Either way the person ends up without a household, as after sign-up, and the
-- app asks them to create a new one (/onboarding). Their account, language and
-- personal settings (user_preferences, push subscriptions) stay. Their finance
-- profile is deleted, so the other member no longer sees it and it cannot show
-- up in a share link; alerts and reminders about the household's listings go
-- too. Listings, statuses, notes and templates stay with the household.
--
-- The last member can leave only by deleting the household and everything in
-- it, which they must ask for explicitly (p_delete_household).

-- Takes a member out of a household. Callers check who may do this.
create function private.detach_member(p_user_id uuid, p_household_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.finance_profile where user_id = p_user_id;
	delete from public.alert a
		using public.listing l
		where a.listing_id = l.id and a.user_id = p_user_id and l.household_id = p_household_id;
	delete from public.reminder r
		using public.listing l
		where r.listing_id = l.id and r.user_id = p_user_id and l.household_id = p_household_id;
	update public.profile set household_id = null
		where id = p_user_id and household_id = p_household_id;
end;
$$;

revoke all on function private.detach_member(uuid, uuid) from public;

-- Removes the other member from the signed-in user's household.
create function public.remove_household_member(p_user_id uuid)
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

	perform private.detach_member(p_user_id, v_household_id);
end;
$$;

revoke all on function public.remove_household_member(uuid) from public, anon;
grant execute on function public.remove_household_member(uuid) to authenticated;

-- The signed-in user leaves their household. Returns 'left', or 'deleted' when
-- they were its last member and asked for the household to be deleted.
create function public.leave_household(p_delete_household boolean default false)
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
		perform private.detach_member(v_user_id, v_household_id);
		return 'left';
	end if;

	-- The last member: leaving deletes the household, but only when asked for,
	-- so a member who thought someone else was still there loses nothing.
	if not coalesce(p_delete_household, false) then
		raise exception 'last_member' using errcode = 'P0001';
	end if;

	perform private.detach_member(v_user_id, v_household_id);
	-- Listings, statuses, notes, areas, templates, share links and open
	-- invitations go with it (on delete cascade).
	delete from public.household where id = v_household_id;
	return 'deleted';
end;
$$;

revoke all on function public.leave_household(boolean) from public, anon;
grant execute on function public.leave_household(boolean) to authenticated;
