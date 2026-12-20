-- AI summary of a listing (issue #55; spec 7.2, 9, 10): one plain line about
-- the home and the things worth asking about before applying, in Swedish and
-- English, made by the AI from the listing's own text. Made once per listing
-- and kept here; a changed title or description makes it stale, and the next
-- run makes it again. Only the server writes it (secret key).

create table public.listing_summary (
	listing_id uuid primary key references public.listing (id) on delete cascade,
	-- public.listing_text_hash() of the text the summary was made from.
	text_hash text not null check (char_length(text_hash) = 32),
	summary_sv text not null check (char_length(summary_sv) between 1 and 300),
	summary_en text not null check (char_length(summary_en) between 1 and 300),
	-- Things to ask about: [{"sv": "...", "en": "...", "quote": "..." | null}].
	red_flags jsonb not null default '[]'::jsonb
		check (jsonb_typeof(red_flags) = 'array' and jsonb_array_length(red_flags) <= 6),
	model text not null check (char_length(model) <= 100),
	created_at timestamptz not null default now()
);

-- A listing that several households follow is summarised once: the run
-- reuses a summary made from the same text (src/lib/server/listing-summary.ts).
create index listing_summary_text_hash on public.listing_summary (text_hash);

comment on table public.listing_summary is
	'AI summary and red flags per listing (issue #55), from the listing text only.';

-- The text a summary is made from, hashed. src/lib/server/listing-summary.ts
-- makes the same hash (textHash()); keep the two in step.
create function public.listing_text_hash(p_title text, p_description text)
returns text
language sql
immutable
set search_path = ''
as $$
	select md5(coalesce(p_title, '') || E'\n' || coalesce(p_description, ''));
$$;

-- Live listings with text and no summary, or one made from older text,
-- newest first. Each comes with the hash of its text now, which the run
-- saves with the summary.
create function public.pending_listing_summaries(p_limit integer default 40)
returns table (
	id uuid,
	title text,
	description text,
	type text,
	area text,
	rooms numeric,
	size_m2 numeric,
	rent_sek integer,
	available_from date,
	available_to date,
	contract_type text,
	furnished boolean,
	text_hash text
)
language sql
stable
security definer
set search_path = ''
as $$
	select l.id, l.title, l.description, l.type, l.area, l.rooms, l.size_m2, l.rent_sek,
		l.available_from, l.available_to, l.contract_type, l.furnished,
		public.listing_text_hash(l.title, l.description)
	from public.listing l
	left join public.listing_summary s on s.listing_id = l.id
	where l.removed_at is null
		and coalesce(l.description, '') <> ''
		and (s.listing_id is null
			or s.text_hash <> public.listing_text_hash(l.title, l.description))
	order by l.first_seen_at desc
	limit least(greatest(coalesce(p_limit, 40), 0), 200);
$$;

revoke execute on function public.pending_listing_summaries(integer) from public, anon, authenticated;
grant execute on function public.pending_listing_summaries(integer) to service_role;
grant execute on function public.listing_text_hash(text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.listing_summary enable row level security;

grant select on public.listing_summary to authenticated;
grant select, insert, update, delete on public.listing_summary to service_role;

create policy "Members can read their listings' summaries"
	on public.listing_summary for select to authenticated
	using (exists (
		select 1 from public.listing l
		where l.id = listing_id and l.household_id = private.current_household_id()
	));
