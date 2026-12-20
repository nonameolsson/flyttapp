-- Admin: accounts without a household (spec 7.1). Sign-up is open, so people
-- who never finished onboarding, or who left or were removed, have a profile
-- but no household and never show up in admin_overview(). Email, name and
-- when/why they lost a household only; no finances or listings.
-- Safe to apply while the current app runs: it only adds a function.
create function public.admin_accounts()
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
			'id', p.id,
			'email', p.email,
			'display_name', p.display_name,
			'created_at', p.created_at,
			'onboarded_at', p.onboarded_at,
			'left_household_name', p.left_household_name,
			'left_household_reason', p.left_household_reason,
			'left_household_at', p.left_household_at
		) order by p.created_at desc)
		from public.profile p
		where p.household_id is null
	), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;
