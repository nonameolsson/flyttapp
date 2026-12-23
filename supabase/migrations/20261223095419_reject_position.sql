-- A member can remove a wrong looked-up position from a home (issue #266,
-- spec 7.8). The mark is on the household's own listing row; the shared cache
-- geocoded_address stays as it is. A position a source states later still wins,
-- and a changed address is looked up again. Travel times from the removed
-- position go with listing_commute_times_moved.
--
-- Safe to apply while the current app runs: one new nullable column, three
-- functions replaced with the same arguments and answers, and one new function.

alter table public.listing add column position_rejected_at timestamptz;

comment on column public.listing.position_rejected_at is
	'When a member removed the looked-up position (spec 7.8). Null: not removed. No position is looked up while it is set.';

create or replace function private.fill_listing_position()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_found public.geocoded_address;
begin
	if new.created_by is not null then
		new.position_looked_up := false;
		return new;
	end if;

	-- The mark is about one address: another one is looked up again.
	if tg_op = 'UPDATE' and new.position_rejected_at is not null
		and (private.geocode_key(new.address), private.geocode_town(new.area))
			is distinct from (private.geocode_key(old.address), private.geocode_town(old.area))
	then
		new.position_rejected_at := null;
	end if;

	-- Left empty for a home whose looked-up position a member removed.
	if new.position_rejected_at is null then
		select * into v_found
		from public.geocoded_address g
		where g.address_key = private.geocode_key(new.address)
			and g.town_key = private.geocode_town(new.area)
			and g.lat is not null;
	end if;

	if new.lat is null or new.lng is null then
		-- A position a source stated stays while the address does: the main
		-- source writes none every hour, also when another source gave one.
		if tg_op = 'UPDATE' and old.lat is not null and not old.position_looked_up
			and old.address is not distinct from new.address
			and old.area is not distinct from new.area
		then
			new.lat := old.lat;
			new.lng := old.lng;
		else
			new.lat := v_found.lat;
			new.lng := v_found.lng;
		end if;
	end if;

	new.position_looked_up := v_found.lat is not null
		and new.lat is not distinct from v_found.lat
		and new.lng is not distinct from v_found.lng;
	return new;
end;
$$;

create or replace trigger listing_fill_position_moved
	before update of lat, lng, address, area, position_rejected_at on public.listing
	for each row execute function private.fill_listing_position();

create or replace function public.pending_geocodes(p_limit integer default 20)
returns table (
	address_key text,
	town_key text,
	address text,
	area text,
	municipality text,
	town_lat double precision,
	town_lng double precision
)
language sql
stable
security definer
set search_path = ''
as $$
	select h.address_key, h.town_key, h.address, h.area, h.municipality, t.lat, t.lng
	from (
		select distinct on (k.address_key, k.town_key)
			k.address_key, k.town_key, l.address, l.area, l.municipality, l.first_seen_at
		from public.listing l
		cross join lateral (
			select private.geocode_key(l.address) as address_key,
				private.geocode_town(l.area) as town_key
		) k
		where l.created_by is null
			and l.removed_at is null
			and (l.lat is null or l.lng is null)
			and l.position_rejected_at is null
			and k.address_key ~ '\d'
			and not exists (
				select 1 from public.geocoded_address g
				where g.address_key = k.address_key and g.town_key = k.town_key
					and (g.lat is not null or g.looked_up_at > now() - interval '30 days')
			)
		order by k.address_key, k.town_key, l.first_seen_at desc
	) h
	left join lateral (
		select town.lat, town.lng
		from public.town
		where private.fold_town_name(town.name) = private.fold_town_name(h.town_key)
		order by town.population desc, town.id
		limit 1
	) t on true
	order by h.first_seen_at desc, h.address_key
	limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

create or replace function public.save_geocoded_address(
	p_address_key text,
	p_town_key text,
	p_lat double precision,
	p_lng double precision
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_count integer := 0;
begin
	insert into public.geocoded_address (address_key, town_key, lat, lng)
	values (p_address_key, p_town_key, p_lat, p_lng)
	on conflict (address_key, town_key) do update
		set lat = excluded.lat, lng = excluded.lng, looked_up_at = now();

	if p_lat is not null then
		update public.listing l set lat = p_lat, lng = p_lng
		where l.created_by is null
			and (l.lat is null or l.lng is null)
			and l.position_rejected_at is null
			and private.geocode_key(l.address) = p_address_key
			and private.geocode_town(l.area) = p_town_key;
		get diagnostics v_count = row_count;
	end if;
	return v_count;
end;
$$;

-- Removes (true) or takes back (false) the looked-up position of one of the
-- household's own homes. Only a looked-up position can be removed.
create function public.set_listing_position_rejected(p_listing uuid, p_rejected boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	if p_rejected then
		update public.listing set
			position_rejected_at = coalesce(position_rejected_at, now()),
			lat = null,
			lng = null
		where id = p_listing
			and household_id = private.current_household_id()
			and (position_looked_up or (position_rejected_at is not null and lat is null));
	else
		-- lat and lng are named so that the triggers on a move run; the
		-- fill trigger puts the looked-up position back.
		update public.listing set position_rejected_at = null, lat = lat, lng = lng
		where id = p_listing and household_id = private.current_household_id();
	end if;
	if not found then
		raise exception 'listing_not_found';
	end if;
end;
$$;

revoke all on function public.set_listing_position_rejected(uuid, boolean) from public, anon;
grant execute on function public.set_listing_position_rejected(uuid, boolean) to authenticated;
