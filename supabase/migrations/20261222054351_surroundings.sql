-- About the area (spec 7.18, issue #198): what OpenStreetMap has around a
-- home, for the listing page's close-by and noise lines.
--
-- One row per place, not per listing: positions are rounded to a thousandth
-- of a degree (about 100 m), so homes near each other share one Overpass
-- query. The table holds map data only, nothing about households. Which
-- places have a row still hints at where people look, so members cannot read
-- the table; listing_surroundings() gives them their own listings' rows.
--
-- Also the way a home's balcony or windows face, which the household shares.
--
-- Safe to apply while the current app runs: a new table, a new nullable
-- column on listing, new functions, and one more stage name allowed in job_run.

create table public.surroundings (
	-- Thousandths of a degree: 55557 is 55.557.
	cell_lat integer not null check (cell_lat between -90000 and 90000),
	cell_lng integer not null check (cell_lng between -180000 and 180000),
	-- The nearest objects of each kind with their shape (src/lib/surroundings.ts);
	-- null until a lookup has succeeded.
	features jsonb check (features is null or jsonb_typeof(features) = 'array'),
	fetched_at timestamptz,
	-- When Overpass was last asked, so a failed lookup is not repeated at once.
	attempted_at timestamptz not null default now(),
	primary key (cell_lat, cell_lng),
	constraint surroundings_fetched check ((features is null) = (fetched_at is null))
);

comment on table public.surroundings is
	'What OpenStreetMap has around a place, shared by the homes within about 100 m (spec 7.18). Map data only.';

alter table public.surroundings enable row level security;

revoke all on public.surroundings from anon, authenticated;
grant select, insert, update, delete on public.surroundings to service_role;

-- The only place a position is rounded, so the page and the hourly run agree.
create function private.surroundings_cell(p_degrees double precision)
returns integer
language sql
immutable
set search_path = ''
as $$
	select round(p_degrees * 1000)::integer;
$$;

revoke all on function private.surroundings_cell(double precision) from public;

-- The place one of the caller's household's listings belongs to, with what is
-- saved for it: no row without a position, nulls before the first lookup.
create function public.listing_surroundings(p_listing uuid)
returns table (
	cell_lat integer,
	cell_lng integer,
	features jsonb,
	fetched_at timestamptz,
	attempted_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
	select c.lat, c.lng, s.features, s.fetched_at, s.attempted_at
	from public.listing l
	cross join lateral (
		select private.surroundings_cell(l.lat) as lat, private.surroundings_cell(l.lng) as lng
	) c
	left join public.surroundings s on s.cell_lat = c.lat and s.cell_lng = c.lng
	where l.id = p_listing
		and l.household_id = (select private.current_household_id())
		and l.lat is not null and l.lng is not null;
$$;

revoke all on function public.listing_surroundings(uuid) from public, anon;
grant execute on function public.listing_surroundings(uuid) to authenticated;

-- The places of live listings to look up next: those never found first (the
-- ones that failed last), then those older than 90 days. A place asked about
-- in the last 50 minutes waits for the next hourly run.
create function public.pending_surroundings(p_limit integer default 5)
returns table (cell_lat integer, cell_lng integer)
language sql
stable
security definer
set search_path = ''
as $$
	with cell as (
		select private.surroundings_cell(l.lat) as lat, private.surroundings_cell(l.lng) as lng,
			max(l.first_seen_at) as newest
		from public.listing l
		where l.lat is not null and l.lng is not null and l.removed_at is null
		group by 1, 2
	)
	select c.lat, c.lng
	from cell c
	left join public.surroundings s on s.cell_lat = c.lat and s.cell_lng = c.lng
	where (s.fetched_at is null or s.fetched_at < now() - interval '90 days')
		and (s.attempted_at is null or s.attempted_at < now() - interval '50 minutes')
	order by (s.fetched_at is not null), s.attempted_at nulls first, c.newest desc, c.lat, c.lng
	limit least(greatest(coalesce(p_limit, 5), 1), 100);
$$;

revoke all on function public.pending_surroundings(integer) from public, anon, authenticated;
grant execute on function public.pending_surroundings(integer) to service_role;

-- The hourly run records the lookup stage too (issue #118).
alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'alerts', 'digests', 'reminders', 'queue_reminders',
		'vacancy_pages', 'prune_notifications', 'summaries', 'surroundings'
	));

-- The way the balcony or windows face, for the hours of sun: a fact about the
-- home, so the household shares it. Members cannot edit fetched listings, so it
-- has its own way in; no source writes it.
alter table public.listing add column facing text
	constraint listing_facing_check check (facing in ('n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'));

comment on column public.listing.facing is
	'The way the balcony or windows face, picked by a member (spec 7.18). Null: not picked; the page then reads it from the listing''s text.';

-- Sets or (with null) clears it on one of the household's own listings.
create function public.set_listing_facing(p_listing uuid, p_facing text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	update public.listing set facing = p_facing
		where id = p_listing and household_id = private.current_household_id();
	if not found then
		raise exception 'listing_not_found';
	end if;
end;
$$;

revoke all on function public.set_listing_facing(uuid, text) from public, anon;
grant execute on function public.set_listing_facing(uuid, text) to authenticated;
