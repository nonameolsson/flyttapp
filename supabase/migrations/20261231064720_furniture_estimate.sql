-- The feed's estimate of whether the household's furniture has room (spec 7.21, 7.2): which
-- pieces come along, the shape of each drawing, and the plans that the hourly run reads ahead.
--
-- Safe to apply while the current app runs: new columns with a default or null, which it does
-- not read, new functions, and one more stage allowed in job_run. public.export_my_data()
-- returns whole rows, so the new columns are in it already.

alter table public.furniture add column coming boolean not null default true;
comment on column public.furniture.coming is
	'False for a piece that will not come along, which the estimate then leaves out (spec 7.21).';
grant insert (coming), update (coming) on public.furniture to authenticated;

-- Heights are shares of the drawing's height, so sizes need its shape. A reading keeps its own
-- as `ratio`.
alter table public.plan_scale add column ratio real check (ratio between 0.05 and 20);
comment on column public.plan_scale.ratio is
	'The drawing''s width over its height, as the browser saw it when the scale was saved; null until known (spec 7.21).';
grant insert (ratio), update (ratio) on public.plan_scale to authenticated;

comment on column public.plan_reading.reading is
	'{kind, scale, rooms, doors, furniture, wardrobes, windows, north, ratio}, see src/lib/plan-reading.ts; without a part when read before AI looked for it.';

-- ---------------------------------------------------------------------------
-- Reading plans ahead
-- ---------------------------------------------------------------------------

-- Members whose household has furniture, each with the live homes that have a plan nobody has
-- read. The app scores the homes, as only it can, and reads those that matter to the member.
-- A plan that failed twice is left for a member to try. `known`: read for another household, so
-- claim_plan_reading() copies it without a call.
create function public.pending_plan_readings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(recipient), '[]'::jsonb)
	from (
		select jsonb_build_object(
			'user_id', p.id,
			'preferences', to_jsonb(up),
			'listings', homes.list,
			'areas', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'name', a.name, 'center_lat', a.center_lat, 'center_lng', a.center_lng
				) order by a.created_at), '[]'::jsonb)
				from public.search_area a
				where a.household_id = p.household_id
			)
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select jsonb_agg(home.fields order by home.first_seen_at desc) as list
			from (
				select l.first_seen_at, jsonb_build_object(
					'id', l.id, 'title', l.title, 'description', l.description,
					'address', l.address, 'area', l.area, 'lat', l.lat, 'lng', l.lng,
					'rooms', l.rooms, 'rent_sek', l.rent_sek, 'utilities_sek', l.utilities_sek,
					'balcony', l.balcony, 'garden', l.garden, 'build_year', l.build_year,
					'renovation_year', l.renovation_year, 'available_from', l.available_from,
					'first_seen_at', l.first_seen_at,
					'contract_type', l.contract_type, 'available_to', l.available_to,
					'sources', (
						select coalesce(jsonb_agg(jsonb_build_object(
							'source', ls.source, 'posted_at', ls.posted_at
						)), '[]'::jsonb)
						from public.listing_source ls
						where ls.listing_id = l.id
					),
					'saved', coalesce(now_is.status, 'new') <> 'new',
					'plans', plans.list
				) as fields
				from public.listing l
				left join lateral (
					select s.status from public.listing_status s
					where s.listing_id = l.id
					order by s.changed_at desc limit 1
				) now_is on true
				cross join lateral (
					select jsonb_agg(jsonb_build_object(
						'url', plan.url,
						'known', exists (
							select 1 from public.plan_reading other
							where other.plan_url = plan.url
								and other.reading ?& array['furniture', 'wardrobes', 'windows', 'north']
						)
					) order by plan.url) as list
					from (
						select distinct url.value #>> '{}' as url
						from public.listing_source ls
						cross join lateral jsonb_array_elements(
							case when jsonb_typeof(ls.raw_payload -> 'floorPlans') = 'array'
								then ls.raw_payload -> 'floorPlans' else '[]'::jsonb end
						) url
						where ls.listing_id = l.id
							and jsonb_typeof(url.value) = 'string'
							and url.value #>> '{}' like 'https://%'
							and char_length(url.value #>> '{}') <= 1000
					) plan
					where not exists (
						select 1 from public.plan_reading r
						where r.listing_id = l.id and r.plan_url = plan.url
							and (
								r.reading is not null or r.attempts >= 2
								or (not r.failed and r.updated_at > now() - interval '2 minutes')
							)
					)
				) plans
				where l.household_id = p.household_id
					and l.removed_at is null
					and plans.list is not null
					and coalesce(now_is.status, 'new') not in ('rejected', 'declined')
					and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				order by l.first_seen_at desc
				limit 200
			) home
		) homes
		where not up.alerts_paused
			and homes.list is not null
			and exists (
				select 1 from public.furniture f where f.household_id = p.household_id and f.coming
			)
	) recipients;
$$;

revoke all on function public.pending_plan_readings() from public, anon, authenticated;
grant execute on function public.pending_plan_readings() to service_role;

-- ---------------------------------------------------------------------------
-- The shape of drawings whose scale or reading is from before it was kept
-- ---------------------------------------------------------------------------

-- In no order, so that a drawing that is gone never keeps the others waiting.
create function public.plans_without_ratio(p_limit integer)
returns setof text
language sql
volatile
security definer
set search_path = ''
as $$
	select plan_url from (
		select s.plan_url from public.plan_scale s
		join public.listing l on l.id = s.listing_id and l.removed_at is null
		where s.ratio is null
		union
		select r.plan_url from public.plan_reading r
		join public.listing l on l.id = r.listing_id and l.removed_at is null
		where r.reading ->> 'kind' = 'flat' and not r.reading ? 'ratio'
	) plans
	order by random()
	limit least(greatest(coalesce(p_limit, 0), 0), 50);
$$;

revoke all on function public.plans_without_ratio(integer) from public, anon, authenticated;
grant execute on function public.plans_without_ratio(integer) to service_role;

create function public.set_plan_ratio(p_plan_url text, p_ratio real)
returns void
language sql
security definer
set search_path = ''
as $$
	update public.plan_scale set ratio = p_ratio where plan_url = p_plan_url and ratio is null;
	update public.plan_reading set reading = reading || jsonb_build_object('ratio', p_ratio)
	where plan_url = p_plan_url and reading is not null and not reading ? 'ratio';
$$;

revoke all on function public.set_plan_ratio(text, real) from public, anon, authenticated;
grant execute on function public.set_plan_ratio(text, real) to service_role;

alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'warning_signs', 'alerts', 'digests', 'reminders',
		'listing_changes', 'queue_reminders', 'move_reminders', 'vacancy_pages',
		'status_notices', 'prune_notifications', 'viewing_photos', 'plan_readings', 'summaries',
		'surroundings'
	));
