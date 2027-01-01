-- A balcony outside the landlord's picture (spec 7.21): a drawing often ends right at the walls,
-- and a balcony that is corrected, with its furniture, its doors and its floor, then has no place
-- on it. Places are still shares of the drawing, but may be up to half of it outside. The app says
-- the same with OUTSIDE in src/lib/furniture.ts: change both together.
--
-- Safe to apply while the current app runs: it only allows more than before, and what the app
-- saves today is within it. The functions are as they were but for the limits.

create or replace function private.valid_plan_points(p_list jsonb, p_keys text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
	select case when p_list is null then true
		when jsonb_typeof(p_list) <> 'array' then false
		when jsonb_array_length(p_list) > 80 then false
		else not exists (
			select 1 from jsonb_array_elements(p_list) e(item)
			where case when jsonb_typeof(e.item) <> 'object' then true
				when (select count(*) from jsonb_object_keys(e.item)) <> cardinality(p_keys) then true
				else exists (
					select 1 from unnest(p_keys) k
					where case when jsonb_typeof(e.item -> k) is distinct from 'number' then true
						else (e.item ->> k)::numeric not between -0.5 and 1.5 end
				) end
		) end;
$$;

create or replace function private.valid_plan_rooms(p_rooms jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
	select case when jsonb_typeof(p_rooms) = 'array' then
		jsonb_array_length(p_rooms) <= 40 and not exists (
			select 1 from jsonb_array_elements(p_rooms) r
			where jsonb_typeof(r) <> 'object'
				or jsonb_typeof(r -> 'name') is distinct from 'string'
				or char_length(btrim(r ->> 'name')) not between 1 and 40
				or private.has_personnummer(r ->> 'name')
				or (select count(*) from jsonb_object_keys(r)) <> 5
				or jsonb_typeof(r -> 'x1') is distinct from 'number'
				or jsonb_typeof(r -> 'y1') is distinct from 'number'
				or jsonb_typeof(r -> 'x2') is distinct from 'number'
				or jsonb_typeof(r -> 'y2') is distinct from 'number'
				or not coalesce(jsonb_path_match(
					r, '$.x1 >= -0.5 && $.y1 >= -0.5 && $.x2 <= 1.5 && $.y2 <= 1.5 && $.x1 < $.x2 && $.y1 < $.y2',
					silent => true
				), false)
		)
	else false end;
$$;

create or replace function private.valid_plan_materials(p_materials jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
	select case when jsonb_typeof(p_materials) = 'object'
		and jsonb_typeof(p_materials -> 'rooms') = 'array'
		and jsonb_typeof(p_materials -> 'kitchen') in ('null', 'object')
		and (select count(*) from jsonb_object_keys(p_materials)) = 2
	then
		jsonb_array_length(p_materials -> 'rooms') <= 40 and not exists (
			select 1 from jsonb_array_elements(p_materials -> 'rooms') r
			where jsonb_typeof(r) <> 'object'
				or (select count(*) from jsonb_object_keys(r)) <> 4
				or jsonb_typeof(r -> 'x') is distinct from 'number'
				or jsonb_typeof(r -> 'y') is distinct from 'number'
				or not coalesce(jsonb_path_match(
					r, '$.x >= -0.5 && $.x <= 1.5 && $.y >= -0.5 && $.y <= 1.5', silent => true
				), false)
				or not coalesce(private.valid_plan_surface(r -> 'floor', array['wood', 'tiles', 'plain']), false)
				or not coalesce(private.valid_plan_surface(r -> 'wall', array['paint', 'tiles']), false)
		)
		and case when jsonb_typeof(p_materials -> 'kitchen') = 'null' then true
			when jsonb_typeof(p_materials #> '{kitchen,units}') is distinct from 'array' then false
			else
				(select count(*) from jsonb_object_keys(p_materials -> 'kitchen')) = 3
				and coalesce(p_materials #>> '{kitchen,fronts}' ~ '^#[0-9a-f]{6}$', false)
				and coalesce(p_materials #>> '{kitchen,top}' ~ '^#[0-9a-f]{6}$', false)
				and jsonb_array_length(p_materials #> '{kitchen,units}') <= 6
				and not exists (
					select 1 from jsonb_array_elements(p_materials #> '{kitchen,units}') u
					where jsonb_typeof(u) <> 'object'
						or (select count(*) from jsonb_object_keys(u)) <> 4
						or jsonb_typeof(u -> 'x1') is distinct from 'number'
						or jsonb_typeof(u -> 'y1') is distinct from 'number'
						or jsonb_typeof(u -> 'x2') is distinct from 'number'
						or jsonb_typeof(u -> 'y2') is distinct from 'number'
						or not coalesce(jsonb_path_match(
							u, '$.x1 >= 0 && $.y1 >= 0 && $.x2 <= 1 && $.y2 <= 1 && $.x1 < $.x2 && $.y1 < $.y2',
							silent => true
						), false)
				)
			end
	else false end;
$$;

alter table public.furniture_place
	drop constraint furniture_place_x_check,
	drop constraint furniture_place_y_check,
	add constraint furniture_place_x_check check (x between -0.5 and 1.5),
	add constraint furniture_place_y_check check (y between -0.5 and 1.5);
alter table public.plan_door
	drop constraint plan_door_x_check,
	drop constraint plan_door_y_check,
	add constraint plan_door_x_check check (x between -0.5 and 1.5),
	add constraint plan_door_y_check check (y between -0.5 and 1.5);
alter table public.plan_measure
	drop constraint plan_measure_x_check,
	drop constraint plan_measure_y_check,
	add constraint plan_measure_x_check check (x between -0.5 and 1.5),
	add constraint plan_measure_y_check check (y between -0.5 and 1.5);
