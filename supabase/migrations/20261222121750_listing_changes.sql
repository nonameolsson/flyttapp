-- What a source changed about a home: its rent, move-in date or last
-- application day, and that a removed home is back (issue #219, spec 7.2,
-- 7.4, 7.7).
--
-- ingest_listings() writes over a listing on every fetch, so it now also notes
-- what the main source changed in public.listing_change. Members with the home
-- at Saved or further are told once each by the hourly run
-- (pending_listing_changes(), logged in listing_change_notice); the text is
-- made in TypeScript (src/lib/home-changes.ts).
--
-- Safe to apply while the current app runs: two new tables, four new nullable
-- columns, one new function, functions replaced with the same arguments and
-- answers, and two checks that only widen. Until the new app is live the
-- changes are recorded and wait.

-- ---------------------------------------------------------------------------
-- What each source last stated
-- ---------------------------------------------------------------------------

-- Named apart from the listing's own columns, so functions that join the two
-- keep working. A listing's own values can change without its source changing anything: when
-- two sources are merged or split, or when another source takes over. So a
-- change is told by comparing a source with what the same source said before.
alter table public.listing_source
	add column stated_rent_sek integer,
	add column stated_available_from date,
	add column stated_closes_at date;

comment on column public.listing_source.stated_rent_sek is
	'The rent this source last stated; compared at the next fetch to find a change (spec 7.4).';
comment on column public.listing_source.stated_available_from is
	'The move-in date this source last stated (spec 7.4).';
comment on column public.listing_source.stated_closes_at is
	'The last application day this source last stated (spec 7.4).';

-- The listings' values come from their main source, so the first fetch after
-- this can already find a change. A day a member confirmed is not the source's.
update public.listing_source s set
	stated_rent_sek = l.rent_sek,
	stated_available_from = l.available_from,
	stated_closes_at = case when l.closes_at_confirmed_at is null then l.closes_at end
from public.listing l
where l.id = s.listing_id
	and l.created_by is null
	and s.id = (
		select m.id
		from public.listing_source m
		where m.listing_id = l.id and m.source not in ('manual', 'facebook')
		order by m.removed_at is not null, m.created_at, m.id
		limit 1
	);

-- ---------------------------------------------------------------------------
-- The changes
-- ---------------------------------------------------------------------------

create table public.listing_change (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null references public.household (id) on delete cascade,
	field text not null check (field in ('rent_sek', 'available_from', 'closes_at', 'returned')),
	-- A whole number of kronor, a date (YYYY-MM-DD), or for a home that is back
	-- when it was removed; new_value is then null.
	old_value text not null,
	new_value text,
	changed_at timestamptz not null default now(),
	check ((new_value is null) = (field = 'returned'))
);

comment on table public.listing_change is
	'What a source changed about a home, and that a removed home came back (spec 7.2, 7.4). Written by ingest_listings().';

create index listing_change_listing_id_idx on public.listing_change (listing_id, changed_at);
create index listing_change_household_id_idx on public.listing_change (household_id, changed_at);

create table public.listing_change_notice (
	change_id uuid not null references public.listing_change (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	created_at timestamptz not null default now(),
	-- Null while it is being sent.
	sent_at timestamptz,
	primary key (change_id, user_id)
);

comment on table public.listing_change_notice is
	'Which changes a member has been told about, so each is told once (spec 7.4).';

create index listing_change_notice_user_id_idx on public.listing_change_notice (user_id);

-- Notes what one fetched item changed. p_before is the listing before the
-- item was saved, p_source the source's row before it (null values when the
-- source listed the home for the first time).
create function private.record_listing_changes(
	p_before public.listing,
	p_source public.listing_source,
	p_item jsonb,
	p_main boolean,
	p_now timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- Away for a day at least: a brief gap at the source says nothing. An
	-- admin's removal stays, so the listing is read again.
	if p_before.removed_at <= p_now - interval '24 hours'
		and exists (select 1 from public.listing where id = p_before.id and removed_at is null)
	then
		insert into public.listing_change (listing_id, household_id, field, old_value, changed_at)
		values (
			p_before.id, p_before.household_id, 'returned',
			to_char(p_before.removed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), p_now
		);
	end if;

	-- Only the main source's values are the listing's own.
	if not p_main then
		return;
	end if;

	-- The source said one thing and now says another, and what it said is what
	-- the home showed (unless it had left the value out for a while).
	insert into public.listing_change (listing_id, household_id, field, old_value, new_value, changed_at)
	select p_before.id, p_before.household_id, v.field, v.said, v.says, p_now
	from (values
		('rent_sek', p_source.stated_rent_sek::text, p_before.rent_sek::text,
			((p_item ->> 'rent_sek')::integer)::text),
		-- A day without a year ("från 1 mars") is read as the next one, so once it
		-- has passed the same text gives next year's.
		('available_from', case
				when p_source.stated_available_from >= p_now::date
					or (p_item ->> 'available_from')::date <> p_source.stated_available_from + interval '1 year'
				then p_source.stated_available_from::text
			end,
			p_before.available_from::text, ((p_item ->> 'available_from')::date)::text),
		-- A day the member confirmed stays, whatever the source says.
		('closes_at', case when p_before.closes_at_confirmed_at is null then p_source.stated_closes_at::text end,
			p_before.closes_at::text, ((p_item ->> 'closes_at')::date)::text)
	) as v (field, said, showed, says)
	where v.said <> v.says
		and (v.showed is null or v.showed = v.said);
end;
$$;

revoke all on function private.record_listing_changes(
	public.listing, public.listing_source, jsonb, boolean, timestamptz
) from public;

-- As in 20261219280000_landlord_sources.sql, keeping what each source stated
-- and noting what it changed.
create or replace function public.ingest_listings(p_source text, p_listings jsonb, p_household uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_now timestamptz := now();
	v_household uuid;
	v_item jsonb;
	v_listing_id uuid;
	v_main boolean;
	v_source public.listing_source;
	v_before public.listing;
	v_new integer := 0;
	v_new_here integer;
	v_found integer := coalesce(jsonb_array_length(p_listings), 0);
begin
	if p_source not in ('qasa', 'boio')
		and not exists (select 1 from public.landlord where id = p_source)
	then
		raise exception 'unknown_source' using errcode = '22023';
	end if;
	if jsonb_typeof(p_listings) is distinct from 'array' then
		raise exception 'invalid_listings' using errcode = '22023';
	end if;

	for v_household in
		select id from public.household where p_household is null or id = p_household
	loop
		v_new_here := 0;

		for v_item in select value from jsonb_array_elements(p_listings) loop
			-- The source's row as the last fetch left it; null when the source
			-- lists the home for the first time.
			select * into v_source
			from public.listing_source
			where household_id = v_household
				and source = p_source
				and external_id = v_item ->> 'external_id';
			v_listing_id := v_source.listing_id;

			if v_listing_id is null then
				v_listing_id := private.find_duplicate(
					v_household,
					array[p_source],
					v_item ->> 'address',
					(v_item ->> 'rooms')::numeric,
					(v_item ->> 'size_m2')::numeric,
					(v_item ->> 'rent_sek')::integer
				);

				if v_listing_id is null then
					insert into public.listing (
						household_id, title, description, address, area, lat, lng, type, rooms,
						size_m2, rent_sek, utilities_sek, balcony, garden, build_year,
						renovation_year, available_from, available_to, closes_at, contract_type,
						furnished, first_seen_at, last_seen_at
					)
					values (
						v_household,
						v_item ->> 'title',
						v_item ->> 'description',
						v_item ->> 'address',
						v_item ->> 'area',
						(v_item ->> 'lat')::double precision,
						(v_item ->> 'lng')::double precision,
						coalesce(v_item ->> 'type', 'other'),
						(v_item ->> 'rooms')::numeric,
						(v_item ->> 'size_m2')::numeric,
						(v_item ->> 'rent_sek')::integer,
						(v_item ->> 'utilities_sek')::integer,
						(v_item ->> 'balcony')::boolean,
						(v_item ->> 'garden')::boolean,
						(v_item ->> 'build_year')::smallint,
						(v_item ->> 'renovation_year')::smallint,
						(v_item ->> 'available_from')::date,
						(v_item ->> 'available_to')::date,
						(v_item ->> 'closes_at')::date,
						coalesce(v_item ->> 'contract_type', 'unknown'),
						(v_item ->> 'furnished')::boolean,
						v_now,
						v_now
					)
					returning id into v_listing_id;

					v_new_here := v_new_here + 1;
				end if;

				insert into public.listing_source (
					listing_id, household_id, source, external_id, url, posted_at, raw_payload,
					last_seen_at, stated_rent_sek, stated_available_from,
					stated_closes_at
				)
				values (
					v_listing_id,
					v_household,
					p_source,
					v_item ->> 'external_id',
					v_item ->> 'url',
					(v_item ->> 'posted_at')::timestamptz,
					v_item -> 'raw',
					v_now,
					(v_item ->> 'rent_sek')::integer,
					(v_item ->> 'available_from')::date,
					(v_item ->> 'closes_at')::date
				);
			else
				update public.listing_source set
					url = v_item ->> 'url',
					posted_at = (v_item ->> 'posted_at')::timestamptz,
					raw_payload = v_item -> 'raw',
					last_seen_at = v_now,
					removed_at = null,
					-- What it last stated: a value it leaves out for a while is kept.
					stated_rent_sek = coalesce((v_item ->> 'rent_sek')::integer, stated_rent_sek),
					stated_available_from = coalesce((v_item ->> 'available_from')::date, stated_available_from),
					stated_closes_at = coalesce((v_item ->> 'closes_at')::date, stated_closes_at)
				where household_id = v_household
					and source = p_source
					and external_id = v_item ->> 'external_id';
			end if;

			select * into v_before from public.listing where id = v_listing_id;

			-- The main source keeps the listing up to date; others fill gaps.
			select l.created_by is null and coalesce((
				select s.source = p_source
				from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
					and s.source not in ('manual', 'facebook')
				order by s.created_at, s.id
				limit 1
			), false)
			into v_main
			from public.listing l
			where l.id = v_listing_id;

			if v_main then
				update public.listing set
					title = v_item ->> 'title',
					description = v_item ->> 'description',
					address = v_item ->> 'address',
					area = v_item ->> 'area',
					lat = (v_item ->> 'lat')::double precision,
					lng = (v_item ->> 'lng')::double precision,
					type = coalesce(v_item ->> 'type', 'other'),
					rooms = (v_item ->> 'rooms')::numeric,
					size_m2 = (v_item ->> 'size_m2')::numeric,
					rent_sek = (v_item ->> 'rent_sek')::integer,
					utilities_sek = (v_item ->> 'utilities_sek')::integer,
					balcony = (v_item ->> 'balcony')::boolean,
					garden = (v_item ->> 'garden')::boolean,
					build_year = (v_item ->> 'build_year')::smallint,
					renovation_year = (v_item ->> 'renovation_year')::smallint,
					available_from = (v_item ->> 'available_from')::date,
					available_to = (v_item ->> 'available_to')::date,
					closes_at = (v_item ->> 'closes_at')::date,
					contract_type = coalesce(v_item ->> 'contract_type', 'unknown'),
					furnished = (v_item ->> 'furnished')::boolean,
					last_seen_at = v_now,
					removed_at = null
				where id = v_listing_id;
			else
				update public.listing l set
					title = coalesce(l.title, v_item ->> 'title'),
					description = coalesce(l.description, v_item ->> 'description'),
					address = coalesce(l.address, v_item ->> 'address'),
					area = coalesce(l.area, v_item ->> 'area'),
					lat = coalesce(l.lat, (v_item ->> 'lat')::double precision),
					lng = coalesce(l.lng, (v_item ->> 'lng')::double precision),
					type = case when l.type = 'other' then coalesce(v_item ->> 'type', 'other') else l.type end,
					rooms = coalesce(l.rooms, (v_item ->> 'rooms')::numeric),
					size_m2 = coalesce(l.size_m2, (v_item ->> 'size_m2')::numeric),
					rent_sek = coalesce(l.rent_sek, (v_item ->> 'rent_sek')::integer),
					utilities_sek = coalesce(l.utilities_sek, (v_item ->> 'utilities_sek')::integer),
					balcony = coalesce(l.balcony, (v_item ->> 'balcony')::boolean),
					garden = coalesce(l.garden, (v_item ->> 'garden')::boolean),
					build_year = coalesce(l.build_year, (v_item ->> 'build_year')::smallint),
					renovation_year = coalesce(l.renovation_year, (v_item ->> 'renovation_year')::smallint),
					available_from = coalesce(l.available_from, (v_item ->> 'available_from')::date),
					available_to = coalesce(l.available_to, (v_item ->> 'available_to')::date),
					closes_at = coalesce(l.closes_at, (v_item ->> 'closes_at')::date),
					contract_type = case when l.contract_type = 'unknown'
						then coalesce(v_item ->> 'contract_type', 'unknown') else l.contract_type end,
					furnished = coalesce(l.furnished, (v_item ->> 'furnished')::boolean),
					last_seen_at = v_now,
					removed_at = null
				where l.id = v_listing_id;
			end if;

			perform private.record_listing_changes(v_before, v_source, v_item, v_main, v_now);

			-- Images come from the main source, or from any source when there are none.
			if v_main then
				delete from public.listing_image where listing_id = v_listing_id;
			end if;
			if not exists (select 1 from public.listing_image where listing_id = v_listing_id) then
				insert into public.listing_image (listing_id, household_id, url, position)
				select v_listing_id, v_household, image.url, (image.ordinality - 1)::smallint
				from jsonb_array_elements_text(coalesce(v_item -> 'images', '[]'::jsonb))
					with ordinality as image (url, ordinality)
				where image.url ~ '^https://'
				limit 20;
			end if;
		end loop;

		-- This source's listings that the run no longer returned.
		update public.listing_source set removed_at = v_now
		where household_id = v_household
			and source = p_source
			and removed_at is null
			and last_seen_at < v_now;

		-- Listings that no source lists any more.
		update public.listing l set removed_at = v_now
		where l.household_id = v_household
			and l.removed_at is null
			and exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.source = p_source
			)
			and not exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
			);

		v_new := greatest(v_new, v_new_here);
	end loop;

	return jsonb_build_object('found', v_found, 'new', v_new);
end;
$$;

-- As in 20261219510000_area_refresh_first_batch.sql, and homes that an area
-- change brought back are not told about.
create or replace function public.skip_area_refresh_alerts(p_household uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_count integer;
begin
	update public.listing l set alerts_skipped = true
	from public.household h
	where h.id = p_household
		and l.household_id = h.id
		and l.created_by is null
		and not l.alerts_skipped
		and h.areas_fetched_at is not null
		and l.first_seen_at >= h.areas_fetched_at;
	get diagnostics v_count = row_count;

	-- A home that is back because the household searches its area again did not
	-- come back at the source.
	delete from public.listing_change c
	using public.household h
	where h.id = p_household
		and c.household_id = h.id
		and c.field = 'returned'
		and h.areas_fetched_at is not null
		and c.changed_at >= h.areas_fetched_at;
	return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- What to send
-- ---------------------------------------------------------------------------

-- Everything the server needs to tell members, as one JSON array with an
-- entry per member:
--   { user_id, language, preferences: {...}, subscriptions: [...],
--     homes: [{ listing: {...},
--               changes: [{ id, field, old_value, new_value, changed_at }] }] }
-- Changes of the last three days the member has not been told about, oldest
-- first, for homes the household was interested in when they changed and still
-- is. A home that is gone again is left to its own reminder (spec 7.7).
create function public.pending_listing_changes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'user_id', p.id,
		'language', p.language,
		'preferences', jsonb_build_object(
			'quiet_hours_start', up.quiet_hours_start,
			'quiet_hours_end', up.quiet_hours_end,
			'time_zone', up.time_zone
		),
		'subscriptions', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth
			)), '[]'::jsonb)
			from public.push_subscription d
			where d.user_id = p.id
		),
		'homes', homes.list
	)), '[]'::jsonb)
	from public.profile p
	join public.user_preferences up on up.user_id = p.id
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'listing', jsonb_build_object(
				'id', l.id, 'title', l.title, 'address', l.address, 'area', l.area,
				'rent_sek', l.rent_sek, 'rooms', l.rooms
			),
			'changes', changes.list
		) order by changes.latest, l.id) as list
		from public.listing l
		join lateral (
			select s.status from public.listing_status s
			where s.listing_id = l.id
			order by s.changed_at desc
			limit 1
		) st on st.status in ('saved', 'applied', 'viewing_booked', 'offered')
		cross join lateral (
			select max(c.changed_at) as latest,
				jsonb_agg(jsonb_build_object(
					'id', c.id, 'field', c.field, 'old_value', c.old_value,
					'new_value', c.new_value, 'changed_at', c.changed_at
				) order by c.changed_at, c.id) as list
			from public.listing_change c
			where c.listing_id = l.id
				and c.changed_at > now() - interval '3 days'
				and not exists (
					select 1 from public.listing_change_notice n
					where n.change_id = c.id and n.user_id = p.id
				)
				and (
					select s.status from public.listing_status s
					where s.listing_id = l.id and s.changed_at <= c.changed_at
					order by s.changed_at desc
					limit 1
				) in ('saved', 'applied', 'viewing_booked', 'offered')
				-- The last day matters until they have applied. When a reminder has
				-- told the new day already, it is not told again.
				and (
					c.field <> 'closes_at'
					or (
						st.status = 'saved'
						and not exists (
							select 1 from public.reminder r
							where r.listing_id = l.id and r.user_id = p.id
								and r.kind = 'deadline' and r.sent_at >= c.changed_at
						)
					)
				)
		) changes
		where l.household_id = p.household_id
			and l.removed_at is null
			and changes.list is not null
			and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
	) homes
	where homes.list is not null;
$$;

revoke all on function public.pending_listing_changes() from public, anon, authenticated;
grant execute on function public.pending_listing_changes() to service_role;

-- ---------------------------------------------------------------------------
-- The in-app list and the hourly run's log
-- ---------------------------------------------------------------------------

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change', 'listing_change'
		)
	),
	add column change_id uuid references public.listing_change (id) on delete set null;

comment on column public.notification.change_id is
	'The change its title tells, for listing_change; the list closes it once the home says something else (spec 7.4).';

create index notification_change_id_idx on public.notification (change_id) where change_id is not null;

alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'alerts', 'digests', 'reminders', 'listing_changes',
		'queue_reminders', 'move_reminders', 'vacancy_pages', 'status_notices',
		'prune_notifications', 'viewing_photos', 'summaries', 'surroundings'
	));

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.listing_change enable row level security;
alter table public.listing_change_notice enable row level security;

create policy "Members can read their household's listing changes"
	on public.listing_change for select to authenticated
	using (household_id = (select private.current_household_id()));

revoke all on public.listing_change from anon, authenticated;
revoke all on public.listing_change_notice from anon, authenticated;
grant select on public.listing_change to authenticated;
-- Only ingest_listings() writes changes, as its owner.
grant select on public.listing_change to service_role;
-- Only the server reads and writes what has been told.
grant select, insert, update, delete on public.listing_change_notice to service_role;

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- As in 20261222064112_viewing_photos.sql, with each home's changes and which
-- of them the member was told about.
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_household_id uuid;
	v_profile public.profile;
	v_household jsonb := null;
	v_search_areas jsonb := '[]';
	v_places jsonb := '[]';
	v_queues jsonb := '[]';
	v_checks jsonb := '[]';
	v_listings jsonb := '[]';
	v_move_plans jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	select * into v_profile from public.profile where id = v_user_id;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	v_household_id := v_profile.household_id;

	-- The household's shared data. Everything here is filtered by the user's
	-- own household, because a security definer function bypasses RLS.
	if v_household_id is not null then
		select private.export_row(
				to_jsonb(h), v_user_id,
				array['areas_changed_at', 'areas_fetched_at'], array['created_by']
			)
		into v_household
		from public.household h
		where h.id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(a), v_user_id, array['household_id']) order by a.created_at, a.id
			), '[]')
		into v_search_areas
		from public.search_area a
		where a.household_id = v_household_id;

		-- The household's own places (work, school, family). Default places
		-- come from OpenStreetMap and are left out.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(p), v_user_id,
					array['household_id', 'search_area_id', 'osm_id', 'is_default'], array['created_by']
				) order by p.created_at, p.id
			), '[]')
		into v_places
		from public.place p
		where p.household_id = v_household_id and not p.is_default;

		-- The household's housing queues, the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(q), v_user_id, array['household_id'], array['user_id'])
				order by q.created_at, q.id
			), '[]')
		into v_queues
		from public.housing_queue q
		where q.household_id = v_household_id;

		-- The household's checklist (spec 7.5), the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(c), v_user_id, array['household_id'], array['user_id', 'updated_by']
				) order by c.user_id = v_user_id desc, c.item
			), '[]')
		into v_checks
		from public.application_check c
		where c.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(l), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'listing_source', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(s), v_user_id,
									array['household_id', 'listing_id', 'raw_payload']
								) order by s.created_at, s.id
							), '[]')
						from public.listing_source s
						where s.listing_id = l.id and s.household_id = v_household_id
					),
					'listing_image', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(i), v_user_id, array['household_id', 'listing_id']
								) order by i.position, i.id
							), '[]')
						from public.listing_image i
						where i.listing_id = l.id and i.household_id = v_household_id
					),
					'listing_status', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(st), v_user_id,
									array['household_id', 'listing_id'], array['changed_by']
								) order by st.changed_at, st.id
							), '[]')
						from public.listing_status st
						where st.listing_id = l.id and st.household_id = v_household_id
					),
					'listing_change', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(lc), v_user_id, array['household_id', 'listing_id']
								) order by lc.changed_at, lc.id
							), '[]')
						from public.listing_change lc
						where lc.listing_id = l.id and lc.household_id = v_household_id
					),
					'listing_note', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(n), v_user_id,
									array['household_id', 'listing_id'], array['author_id']
								) order by n.created_at, n.id
							), '[]')
						from public.listing_note n
						where n.listing_id = l.id and n.household_id = v_household_id
					),
					'listing_hidden', (
						select private.export_row(
								to_jsonb(hd), v_user_id,
								array['household_id', 'listing_id'], array['hidden_by']
							)
						from public.listing_hidden hd
						where hd.listing_id = l.id and hd.household_id = v_household_id
					),
					'listing_rating', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(r), v_user_id,
									array['household_id', 'listing_id'], array['user_id']
								) order by r.user_id = v_user_id desc, r.updated_at
							), '[]')
						from public.listing_rating r
						where r.listing_id = l.id and r.household_id = v_household_id
							and (
								r.user_id = v_user_id
								or exists (
									select 1 from public.listing_rating mine
									where mine.listing_id = l.id and mine.user_id = v_user_id
								)
							)
					),
					'viewing_check', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vc), v_user_id,
									array['household_id', 'listing_id'], array['updated_by']
								) order by vc.created_at, vc.item
							), '[]')
						from public.viewing_check vc
						where vc.listing_id = l.id and vc.household_id = v_household_id
					),
					-- When and by whom; the picture itself is on the listing's page.
					'viewing_photo', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vp), v_user_id,
									array['household_id', 'listing_id', 'path', 'small_path'],
									array['uploaded_by']
								) order by vp.created_at, vp.id
							), '[]')
						from public.viewing_photo vp
						where vp.listing_id = l.id and vp.household_id = v_household_id
							and vp.uploaded_at is not null
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

		-- The household's moving plans with their tasks (spec 7.19).
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(mp), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'move_task', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mt), v_user_id,
									array['household_id', 'plan_id'], array['assignee_id', 'home_of']
								) order by mt.due_on, mt.id
							), '[]')
						from public.move_task mt
						where mt.plan_id = mp.id and mt.household_id = v_household_id
					)
				) order by mp.created_at, mp.id
			), '[]')
		into v_move_plans
		from public.move_plan mp
		where mp.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(t), v_user_id, array['household_id'], array['created_by']
				) order by t.created_at, t.id
			), '[]')
		into v_templates
		from public.message_template t
		where t.household_id = v_household_id;

		-- Share links without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				jsonb_build_object(
					'id', k.id,
					'label', k.label,
					'fields', k.fields,
					'rent_sek', k.rent_sek,
					'language', k.language,
					'created_by', private.export_author(k.created_by, v_user_id),
					'created_at', k.created_at,
					'expires_at', k.expires_at,
					'revoked_at', k.revoked_at,
					'view_count', (
						select count(*) from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					),
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					)
				) order by k.created_at, k.id
			), '[]')
		into v_share_links
		from public.share_link k
		where k.household_id = v_household_id;
	end if;

	return jsonb_build_object(
		'exported_at', now(),
		'format_version', 1,

		-- About the user.
		'profile', jsonb_build_object(
			'id', v_profile.id,
			'email', v_profile.email,
			'display_name', v_profile.display_name,
			'language', v_profile.language,
			'created_at', v_profile.created_at,
			'household_id', v_profile.household_id,
			'household_name', (select h.name from public.household h where h.id = v_household_id)
		),
		'user_preferences', (
			select private.export_row(to_jsonb(p), v_user_id, array['user_id'])
			from public.user_preferences p
			where p.user_id = v_user_id
		),
		'finance_profile', (
			select private.export_row(
					to_jsonb(f), v_user_id, array['user_id', 'household_id'], array['updated_by']
				)
			from public.finance_profile f
			where f.user_id = v_user_id
		),
		-- One entry per device. The endpoint and keys are credentials for
		-- sending to the device and are left out.
		'push_subscription', (
			select coalesce(jsonb_agg(
					jsonb_build_object('id', ps.id, 'created_at', ps.created_at)
					order by ps.created_at, ps.id
				), '[]')
			from public.push_subscription ps
			where ps.user_id = v_user_id
		),
		'alert', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(a), v_user_id, array['user_id']) order by a.created_at, a.id
				), '[]')
			from public.alert a
			where a.user_id = v_user_id
		),
		'reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.reminder r
			where r.user_id = v_user_id
		),
		'listing_change_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.change_id
				), '[]')
			from public.listing_change_notice n
			where n.user_id = v_user_id
		),
		'queue_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.queue_reminder r
			where r.user_id = v_user_id
		),
		'move_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.move_reminder r
			where r.user_id = v_user_id
		),
		'digest', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(d), v_user_id, array['user_id']) order by d.created_at, d.id
				), '[]')
			from public.digest d
			where d.user_id = v_user_id
		),
		'vacancy_page_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.vacancy_page_notice n
			where n.user_id = v_user_id
		),
		'notification', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.notification n
			where n.user_id = v_user_id
		),
		'app_admin', exists (select 1 from public.app_admin a where a.user_id = v_user_id),
		'admin_action', (
			select coalesce(jsonb_agg(
					jsonb_build_object('action', l.action, 'created_at', l.created_at)
					order by l.created_at, l.id
				), '[]')
			from public.admin_action l
			where l.admin_id = v_user_id
		),
		'landlord_suggestion', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(s), v_user_id, array['household_id', 'suggested_by']
					) order by s.created_at, s.id
				), '[]')
			from public.landlord_suggestion s
			where s.suggested_by = v_user_id
		),
		-- Only invitations the user sent, with the address they typed.
		'household_invitation', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(i), v_user_id, array['household_id', 'invited_by']
					) order by i.created_at, i.id
				), '[]')
			from public.household_invitation i
			where i.invited_by = v_user_id
		),

		-- The household's shared data (empty without a household).
		'household', v_household,
		'search_area', v_search_areas,
		'place', v_places,
		'housing_queue', v_queues,
		'application_check', v_checks,
		'listing', v_listings,
		'move_plan', v_move_plans,
		'message_template', v_templates,
		'share_link', v_share_links
	);
end;
$$;
