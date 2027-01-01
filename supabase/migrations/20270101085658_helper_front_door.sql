-- The helpers' sketch shows the front door, when the household has pointed it out (spec 7.19).
--
-- Safe to apply while the current app runs: the same function, with one more field that the
-- current app does not read.

-- Where the boxes and the furniture go, as it is now. Every field is named
-- here, so a page cannot show more: never what is in a box, a photo, the
-- address, a member's name, a note, a date, a tick or the landlord's drawing.
create or replace function private.helper_payload(p_plan_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'boxes', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'number', b.number, 'room', btrim(b.room), 'fragile', b.fragile, 'heavy', b.heavy
			) order by b.number), '[]')
			from public.moving_box b
			where b.plan_id = mp.id and b.household_id = mp.household_id
		),
		-- The letter and tape of the rooms that boxes go to now.
		'rooms', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'name', r.name, 'letter', r.letter, 'tape', r.tape
			) order by r.letter), '[]')
			from public.moving_room r
			where r.plan_id = mp.id and r.household_id = mp.household_id
				and exists (
					select 1 from public.moving_box b
					where b.plan_id = mp.id and lower(btrim(b.room)) = lower(btrim(r.name))
				)
		),
		-- The rooms and the furniture on each floor plan the ad still has, without its address.
		'plans', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'ratio', s.ratio,
				'mirrored', coalesce(co.mirrored, false),
				-- Only the door that a member has said is the front one, not a guess.
				'front', (
					select jsonb_build_object('x', d.x, 'y', d.y)
					from public.plan_door d
					where d.listing_id = mp.listing_id and d.plan_url = plan.url
						and d.household_id = mp.household_id and d.is_front
				),
				-- The rooms as a member corrected them count before the AI's.
				'rooms', private.only_keys(
					coalesce(ro.rooms, pr.reading -> 'rooms'), array['name', 'x1', 'y1', 'x2', 'y2']
				),
				'furniture', (
					select coalesce(jsonb_agg(jsonb_build_object(
						'name', f.name, 'x', fp.x, 'y', fp.y
					) order by f.created_at, f.name, f.id), '[]')
					from public.furniture_place fp
					join public.furniture f on f.id = fp.furniture_id and f.coming
					where fp.listing_id = mp.listing_id and fp.plan_url = plan.url
						and fp.household_id = mp.household_id
				)
			) order by plan.url), '[]')
			from (
				select distinct url.value #>> '{}' as url
				from public.listing_source ls
				cross join lateral jsonb_array_elements(
					case when jsonb_typeof(ls.raw_payload -> 'floorPlans') = 'array'
						then ls.raw_payload -> 'floorPlans' else '[]'::jsonb end
				) url
				where ls.listing_id = mp.listing_id and ls.household_id = mp.household_id
			) plan
			left join public.plan_rooms ro
				on ro.listing_id = mp.listing_id and ro.plan_url = plan.url
					and ro.household_id = mp.household_id
			left join public.plan_reading pr
				on pr.listing_id = mp.listing_id and pr.plan_url = plan.url
					and pr.household_id = mp.household_id
			left join public.plan_correction co
				on co.listing_id = mp.listing_id and co.plan_url = plan.url
					and co.household_id = mp.household_id
			left join public.plan_scale s
				on s.listing_id = mp.listing_id and s.plan_url = plan.url
					and s.household_id = mp.household_id
			where jsonb_array_length(private.only_keys(
				coalesce(ro.rooms, pr.reading -> 'rooms'), array['name']
			)) > 0
		)
	)
	from public.move_plan mp
	where mp.id = p_plan_id;
$$;
