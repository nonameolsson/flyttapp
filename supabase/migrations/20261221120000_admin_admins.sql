-- Admin: manage who is an admin (issue #115). Until now app_admin could only
-- be changed with SQL. Admins can now list the admins, add one by an existing
-- account's email and remove one, but never the last.
-- Safe to apply while the current app runs: it only adds functions.

-- Every admin, oldest first: email, name and since when.
create function public.admin_admins()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	return coalesce((
		select jsonb_agg(jsonb_build_object(
			'user_id', a.user_id,
			'email', p.email,
			'display_name', p.display_name,
			'created_at', a.created_at,
			'is_self', a.user_id = (select auth.uid())
		) order by a.created_at, p.email)
		from public.app_admin a
		join public.profile p on p.id = a.user_id
	), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_admins() from public, anon;
grant execute on function public.admin_admins() to authenticated;

-- Makes an existing account an admin, found by its email. Returns its id.
create function public.admin_add_admin(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user uuid;
begin
	perform private.require_admin();

	select id into v_user from public.profile
	where lower(email) = lower(trim(coalesce(p_email, '')));
	if v_user is null then
		raise exception 'account_not_found' using errcode = 'P0001';
	end if;

	insert into public.app_admin (user_id) values (v_user)
	on conflict (user_id) do nothing;
	if not found then
		raise exception 'already_admin' using errcode = 'P0001';
	end if;
	return v_user;
end;
$$;

revoke all on function public.admin_add_admin(text) from public, anon;
grant execute on function public.admin_add_admin(text) to authenticated;

-- Removes an admin, also oneself, as long as another admin is left.
create function public.admin_remove_admin(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	-- Lock every admin row, so two admins removing each other at the same
	-- time cannot leave none.
	perform 1 from public.app_admin for update;

	if not exists (select 1 from public.app_admin where user_id = p_user) then
		raise exception 'not_found' using errcode = 'P0001';
	end if;
	if (select count(*) from public.app_admin) <= 1 then
		raise exception 'last_admin' using errcode = 'P0001';
	end if;
	delete from public.app_admin where user_id = p_user;
end;
$$;

revoke all on function public.admin_remove_admin(uuid) from public, anon;
grant execute on function public.admin_remove_admin(uuid) to authenticated;

comment on table public.app_admin is
	'Users who may open the admin page. Added and removed on Admin > Administratörer (admin_add_admin(), admin_remove_admin()); the first one with SQL, see 20261219220000_admin.sql.';
