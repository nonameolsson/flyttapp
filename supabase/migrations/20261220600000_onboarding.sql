-- First-run setup wizard (spec 7.1).
--
-- A new member is taken through a few short steps after sign-up: the
-- household and a town for the person who creates it, then their own wishes,
-- an invitation and this device. profile.onboarded_at says when a member
-- finished (or closed) the wizard; while it is null the app sends them to
-- /onboarding. Members who already have a household are marked as done, so
-- they never see it. Joining or creating a household clears the mark again,
-- so someone who starts over in a new household is shown the steps for it.
--
-- Safe to apply while the current app runs: a nullable column, a grant and a
-- new trigger. The current app does not read the column.

alter table public.profile add column onboarded_at timestamptz;

comment on column public.profile.onboarded_at is
	'When the member finished the first-run setup wizard; null sends them to /onboarding (spec 7.1).';

update public.profile set onboarded_at = now() where household_id is not null;

-- The member marks their own wizard as done.
grant update (onboarded_at) on public.profile to authenticated;

create function private.reset_onboarding()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if new.household_id is not null and new.household_id is distinct from old.household_id then
		new.onboarded_at := null;
	end if;
	return new;
end;
$$;

create trigger profile_reset_onboarding
	before update of household_id on public.profile
	for each row execute function private.reset_onboarding();
