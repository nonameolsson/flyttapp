-- Fetch right away when a household changes its search areas (spec 7.10).
--
-- Before this, a new or changed area waited for the next hourly fetch, so the
-- feed kept showing the old town's listings for up to an hour. Now every
-- change to a household's areas stamps household.areas_changed_at. The app
-- sees that the areas changed since the last fetch, runs the sources for that
-- household at once (POST /api/refresh-areas), and the run marks the listings
-- the new areas no longer cover as removed, as the hourly run does.
--
-- Safe to apply while the current app runs: it only adds two columns, a
-- trigger and a function that the current app does not use.

alter table public.household
	add column areas_changed_at timestamptz,
	add column areas_fetched_at timestamptz;

comment on column public.household.areas_changed_at is
	'When a search area was last added, changed or removed (spec 7.10).';
comment on column public.household.areas_fetched_at is
	'When a fetch for the household''s areas last started; older than areas_changed_at means one is due.';

-- Members read these with the household (select is already granted); only
-- the trigger and the fetch set them.

create function private.touch_household_areas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	update public.household set areas_changed_at = now()
	where id = case when tg_op = 'DELETE' then old.household_id else new.household_id end;
	return null;
end;
$$;

revoke all on function private.touch_household_areas() from public;

-- The center only moves distance scoring, which needs no fetch; the name
-- does (Boio searches by town name).
create trigger search_area_changed
	after insert or delete or update of name, qasa_area, landlords on public.search_area
	for each row execute function private.touch_household_areas();

-- Claims the fetch for one household when its areas changed since the last
-- one, and answers whether it did, so two tabs never fetch twice. With no
-- household (the hourly run) it marks every household as fetched now.
create function public.claim_area_refresh(p_household uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_count integer;
begin
	update public.household set areas_fetched_at = now()
	where p_household is null
		or (id = p_household and areas_changed_at > coalesce(areas_fetched_at, '-infinity'));
	get diagnostics v_count = row_count;
	return v_count > 0;
end;
$$;

revoke all on function public.claim_area_refresh(uuid) from public, anon, authenticated;
grant execute on function public.claim_area_refresh(uuid) to service_role;

-- Areas saved before this migration may not have been fetched yet: fetch once
-- for every household the next time a member opens the app.
update public.household set areas_changed_at = now();
