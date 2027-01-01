-- The real surroundings outside the windows in 3D (spec 7.21): which floor a home is on, and
-- what OpenStreetMap has around it.
--
-- Safe to apply while the current app runs: a new nullable column on listing, a new table and
-- new functions. Nothing that the running app reads or writes is changed.

-- A fact about the home that the household shares. No source writes it, and members cannot edit
-- fetched listings, so it has its own way in, as listing.facing has.
alter table public.listing add column floor smallint
	constraint listing_floor_check check (floor between 0 and 40);

comment on column public.listing.floor is
	'How many stairs up the home is, as a member said (spec 7.21); 0 is the ground floor. Null: not said.';

-- Sets or (with null) clears it on one of the household's own listings.
create function public.set_listing_floor(p_listing uuid, p_floor integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	update public.listing set floor = p_floor
		where id = p_listing and household_id = private.current_household_id();
	if not found then
		raise exception 'listing_not_found';
	end if;
end;
$$;

revoke all on function public.set_listing_floor(uuid, integer) from public, anon;
grant execute on function public.set_listing_floor(uuid, integer) to authenticated;

-- One row per place of about 100 m, shared by the homes in it, like public.surroundings. It holds
-- map data only, but which places have a row hints at where people look, so members cannot read
-- the table; listing_outside() gives them the row of their own listing.
create table public.outside_view (
	cell_lat integer not null check (cell_lat between -90000 and 90000),
	cell_lng integer not null check (cell_lng between -180000 and 180000),
	-- Houses, trees, streets and water in metres from the middle of the place
	-- (src/lib/outside.ts); null until a lookup has succeeded.
	outside jsonb check (outside is null or jsonb_typeof(outside) = 'object'),
	fetched_at timestamptz,
	-- When the map was last asked, so a failed lookup is not repeated at once.
	attempted_at timestamptz not null default now(),
	primary key (cell_lat, cell_lng),
	constraint outside_view_fetched check ((outside is null) = (fetched_at is null))
);

comment on table public.outside_view is
	'What OpenStreetMap has outside the windows at a place, shared by the homes within about 100 m (spec 7.21). Map data only.';

alter table public.outside_view enable row level security;

revoke all on public.outside_view from anon, authenticated;
grant select, insert, update, delete on public.outside_view to service_role;

-- The place one of the caller's household's listings belongs to, with what is saved for it: no
-- row without a position, nulls before the first lookup.
create function public.listing_outside(p_listing uuid)
returns table (
	cell_lat integer,
	cell_lng integer,
	outside jsonb,
	fetched_at timestamptz,
	attempted_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
	select c.lat, c.lng, o.outside, o.fetched_at, o.attempted_at
	from public.listing l
	cross join lateral (
		select private.surroundings_cell(l.lat) as lat, private.surroundings_cell(l.lng) as lng
	) c
	left join public.outside_view o on o.cell_lat = c.lat and o.cell_lng = c.lng
	where l.id = p_listing
		and l.household_id = (select private.current_household_id())
		and l.lat is not null and l.lng is not null;
$$;

revoke all on function public.listing_outside(uuid) from public, anon;
grant execute on function public.listing_outside(uuid) to authenticated;
