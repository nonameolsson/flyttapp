-- AI rating of a home's condition (issue #18; spec 6, 7.2, 9, 10): how new or
-- worn the home is, read from the listing's own text and first photos, with a
-- one-line reason and what it rests on. The score's condition factor uses it
-- instead of the keyword rule. Made once per listing and kept here; changed
-- text or photos make it stale, and the next run makes it again. Only the
-- server writes it (secret key).

create table public.listing_condition (
	listing_id uuid primary key references public.listing (id) on delete cascade,
	-- public.listing_text_hash() of the text the rating was made from.
	text_hash text not null check (char_length(text_hash) = 32),
	-- Of the photo addresses it was made from (pending_listing_conditions()).
	photos_hash text not null check (char_length(photos_hash) = 32),
	-- 'unknown': neither the text nor the photos say.
	level text not null check (level in ('as_new', 'good', 'worn', 'poor', 'unknown')),
	reason_sv text not null check (char_length(reason_sv) between 1 and 300),
	reason_en text not null check (char_length(reason_en) between 1 and 300),
	-- The listing's own words the rating rests on.
	phrases text[] not null default '{}' check (cardinality(phrases) <= 5),
	-- The photos it rests on, numbered from 1 in the listing's order.
	photos smallint[] not null default '{}' check (cardinality(photos) <= 20),
	model text not null check (char_length(model) <= 100),
	created_at timestamptz not null default now()
);

-- The same home in several households is rated once: the run reuses a rating
-- made from the same text and photos (src/lib/server/listing-condition.ts).
create index listing_condition_text_hash on public.listing_condition (text_hash);

comment on table public.listing_condition is
	'AI rating of the home''s condition per listing (issue #18), from the listing text and photos only.';

-- Live listings with text and no rating, or one made from other text or
-- photos, newest first. Each comes with the first p_photos photos and the
-- hashes the run saves with the rating.
create function public.pending_listing_conditions(
	p_limit integer default 40,
	p_photos integer default 4
)
returns table (
	id uuid,
	title text,
	description text,
	type text,
	build_year integer,
	renovation_year integer,
	photos text[],
	text_hash text,
	photos_hash text
)
language sql
stable
security definer
set search_path = ''
as $$
	with live as (
		select l.id, l.title, l.description, l.type, l.build_year, l.renovation_year,
			l.first_seen_at,
			array(
				select i.url from public.listing_image i
				where i.listing_id = l.id
				order by i.position, i.url
				limit least(greatest(coalesce(p_photos, 4), 0), 20)
			) as photos,
			public.listing_text_hash(l.title, l.description) as text_hash
		from public.listing l
		where l.removed_at is null and coalesce(l.description, '') <> ''
	)
	select v.id, v.title, v.description, v.type, v.build_year::integer,
		v.renovation_year::integer, v.photos, v.text_hash,
		md5(array_to_string(v.photos, E'\n'))
	from live v
	left join public.listing_condition c on c.listing_id = v.id
	where c.listing_id is null
		or c.text_hash <> v.text_hash
		or c.photos_hash <> md5(array_to_string(v.photos, E'\n'))
	order by v.first_seen_at desc, v.id
	limit least(greatest(coalesce(p_limit, 40), 0), 200);
$$;

revoke execute on function public.pending_listing_conditions(integer, integer)
	from public, anon, authenticated;
grant execute on function public.pending_listing_conditions(integer, integer) to service_role;

-- The hourly run records the rating stage too (issue #118).
alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'alerts', 'digests', 'reminders', 'queue_reminders',
		'vacancy_pages', 'prune_notifications', 'summaries'
	));

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.listing_condition enable row level security;

revoke all on public.listing_condition from anon, authenticated;
grant select on public.listing_condition to authenticated;
grant select, insert, update, delete on public.listing_condition to service_role;

create policy "Members can read their listings' condition ratings"
	on public.listing_condition for select to authenticated
	using (exists (
		select 1 from public.listing l
		where l.id = listing_id and l.household_id = private.current_household_id()
	));
