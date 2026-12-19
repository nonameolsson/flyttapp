-- Status tracking, notes and "not interested" per listing (spec 7.3).
--
-- All three are shared within the household. Status changes are kept as a
-- history: each change is a new row with who made it and when, and a
-- listing's current status is its latest row (no row means "new").

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.listing_status (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	status text not null check (status in (
		'new', 'saved', 'applied', 'viewing_booked', 'offered', 'rejected', 'declined', 'signed'
	)),
	-- When the viewing is, for "viewing booked".
	viewing_at timestamptz check (viewing_at is null or status = 'viewing_booked'),
	changed_by uuid default auth.uid() references auth.users (id) on delete set null,
	changed_at timestamptz not null default clock_timestamp()
);

comment on table public.listing_status is
	'Status history of a listing; the latest row is the current status (spec 7.3).';

create index listing_status_listing_idx on public.listing_status (listing_id, changed_at desc);
create index listing_status_household_idx on public.listing_status (household_id);

create table public.listing_note (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	author_id uuid default auth.uid() references auth.users (id) on delete set null,
	body text not null check (char_length(btrim(body)) between 1 and 5000),
	created_at timestamptz not null default clock_timestamp()
);

comment on table public.listing_note is
	'Free-text notes on a listing, shared within the household (spec 7.3).';

create index listing_note_listing_idx on public.listing_note (listing_id, created_at);
create index listing_note_household_idx on public.listing_note (household_id);

-- A row here hides the listing from the household's feed ("not interested")
-- without deleting it; deleting the row shows it again.
create table public.listing_hidden (
	listing_id uuid primary key references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	hidden_by uuid default auth.uid() references auth.users (id) on delete set null,
	hidden_at timestamptz not null default now()
);

comment on table public.listing_hidden is
	'Listings the household marked "not interested" (spec 7.3).';

create index listing_hidden_household_idx on public.listing_hidden (household_id);

-- True when the listing belongs to the signed-in user's household.
create function private.is_household_listing(p_listing_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1 from public.listing
		where id = p_listing_id and household_id = private.current_household_id()
	);
$$;

revoke all on function private.is_household_listing(uuid) from public;
grant execute on function private.is_household_listing(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.listing_status enable row level security;
alter table public.listing_note enable row level security;
alter table public.listing_hidden enable row level security;

revoke all on public.listing_status, public.listing_note, public.listing_hidden
	from anon, authenticated;

-- listing_status: members read the history and add changes as themselves.
-- The history is never edited or deleted (it goes with the listing).
grant select on public.listing_status to authenticated;
grant insert (listing_id, status, viewing_at) on public.listing_status to authenticated;

create policy "Members can read their household's status history"
	on public.listing_status for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can change the status of their household's listings"
	on public.listing_status for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and changed_by = (select auth.uid())
		and private.is_household_listing(listing_id)
	);

-- listing_note: members read all notes in the household, add notes as
-- themselves and delete their own.
grant select, delete on public.listing_note to authenticated;
grant insert (listing_id, body) on public.listing_note to authenticated;

create policy "Members can read their household's notes"
	on public.listing_note for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add notes to their household's listings"
	on public.listing_note for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and author_id = (select auth.uid())
		and private.is_household_listing(listing_id)
	);

create policy "Members can delete their own notes"
	on public.listing_note for delete to authenticated
	using (
		household_id = (select private.current_household_id())
		and author_id = (select auth.uid())
	);

-- listing_hidden: either member can hide a listing or show it again.
grant select, delete on public.listing_hidden to authenticated;
grant insert (listing_id) on public.listing_hidden to authenticated;

create policy "Members can read their household's hidden listings"
	on public.listing_hidden for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can hide their household's listings"
	on public.listing_hidden for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and hidden_by = (select auth.uid())
		and private.is_household_listing(listing_id)
	);

create policy "Members can show hidden listings again"
	on public.listing_hidden for delete to authenticated
	using (household_id = (select private.current_household_id()));
