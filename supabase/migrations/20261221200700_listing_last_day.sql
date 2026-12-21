-- The last application day a member confirmed from the landlord's reply
-- (spec 7.3, 7.7). Members cannot edit fetched listings, and the hourly run
-- writes the source's own day over `closes_at`, so a day the landlord gave the
-- household needs its own way in, and must then stay.
-- Adds one nullable column, a trigger and a function; the running app uses none of them.

alter table public.listing add column closes_at_confirmed_at timestamptz;

comment on column public.listing.closes_at_confirmed_at is
	'When a member confirmed closes_at from the landlord''s reply (spec 7.3). '
	'While set, a fetch no longer changes closes_at. Null: the day comes from the source or the entry form.';

-- A confirmed day stays when anything but set_listing_last_day() updates the listing.
create function private.keep_confirmed_last_day()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if old.closes_at_confirmed_at is not null
		and new.closes_at_confirmed_at is not distinct from old.closes_at_confirmed_at then
		new.closes_at := old.closes_at;
	end if;
	return new;
end;
$$;

create trigger listing_keep_confirmed_last_day
	before update on public.listing
	for each row execute function private.keep_confirmed_last_day();

-- Sets the last application day of one of the household's own listings.
create function public.set_listing_last_day(p_listing uuid, p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	if p_day is null then
		raise exception 'invalid_day';
	end if;
	-- clock_timestamp(): two changes in one transaction still differ.
	update public.listing
		set closes_at = p_day, closes_at_confirmed_at = clock_timestamp()
		where id = p_listing and household_id = private.current_household_id();
	if not found then
		raise exception 'listing_not_found';
	end if;
end;
$$;

revoke execute on function public.set_listing_last_day(uuid, date) from public, anon;
grant execute on function public.set_listing_last_day(uuid, date) to authenticated;
