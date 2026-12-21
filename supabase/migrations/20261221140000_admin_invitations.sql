-- Admin: resend or cancel household invitations (issue #116).
--
-- An invitation has two shapes. The app first records a household_invitation
-- row, then asks Supabase to send the email. Supabase creates the auth user as
-- it sends, so handle_new_user() accepts the row at once and the invited person
-- is already a member of the household, with an account they have never
-- signed in to. A row stays open only when sending failed half way.
-- So an admin's list of waiting invitations holds both: open rows, and members
-- who have never signed in or confirmed their email.
-- Safe to apply while the current app runs: it only adds functions.

-- Every waiting invitation, oldest first. sent_at is when the latest email
-- went out (Supabase moves invited_at forward on each resend).
create function public.admin_invitations()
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
			select i.household_id, i.email, 'invitation' as kind, null::uuid as user_id,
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

revoke all on function public.admin_invitations() from public, anon;
grant execute on function public.admin_invitations() to authenticated;

-- Cancels a waiting invitation by its email. An open row is deleted here and
-- {result: 'deleted'} returned. For a member who has never signed in, the
-- answer is {result: 'account', user_id}: the app then deletes that unused
-- auth user through Supabase's admin API, and its profile goes with it.
-- Anything else (a member who has signed in, an unknown address) is not_found.
create function public.admin_cancel_invitation(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_email text := lower(btrim(coalesce(p_email, '')));
	v_user uuid;
begin
	perform private.require_admin();

	delete from public.household_invitation
	where email = v_email and accepted_at is null;
	if found then
		return jsonb_build_object('result', 'deleted');
	end if;

	select p.id into v_user
	from public.profile p
	join auth.users u on u.id = p.id
	where p.email = v_email
		and p.household_id is not null
		and u.last_sign_in_at is null
		and u.email_confirmed_at is null;
	if v_user is null then
		raise exception 'not_found' using errcode = 'P0001';
	end if;
	return jsonb_build_object('result', 'account', 'user_id', v_user);
end;
$$;

revoke all on function public.admin_cancel_invitation(text) from public, anon;
grant execute on function public.admin_cancel_invitation(text) to authenticated;
