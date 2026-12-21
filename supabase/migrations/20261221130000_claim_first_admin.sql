-- The first admin without SQL. When FIRST_ADMIN_EMAIL is set in Vercel and
-- the project has no admin yet, the server makes the account that signs in
-- with that email the admin, through this function and the secret key.
-- Once any admin exists it does nothing, so the setting can stay.
-- Safe to apply while the current app runs: it only adds a function.
create function public.claim_first_admin(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- One claim at a time, so two sign-ins cannot both become the first.
	lock table public.app_admin in share row exclusive mode;

	if exists (select 1 from public.app_admin) then
		return false;
	end if;
	if not exists (select 1 from public.profile where id = p_user) then
		return false;
	end if;
	insert into public.app_admin (user_id) values (p_user);
	return true;
end;
$$;

-- Only the server's secret key may call it; members never can.
revoke all on function public.claim_first_admin(uuid) from public, anon, authenticated;
grant execute on function public.claim_first_admin(uuid) to service_role;
