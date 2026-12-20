-- Admin: edit a household's search area (issue #117).
--
-- Before this, an admin could only add and remove areas, so changing the Qasa
-- area or the landlords meant removing the area and adding it again, and the
-- household lost the area's id. This updates the row in place, so the
-- search_area_changed trigger stamps household.areas_changed_at (and the
-- places trigger clears places_fetched_at when the center moves) just as when
-- a member edits the area.
--
-- Safe to apply while the current app runs: it only adds a function that the
-- current app does not use.

create function public.admin_update_search_area(
	p_area uuid,
	p_name text,
	p_center_lat double precision,
	p_center_lng double precision,
	p_qasa_area text,
	p_landlords text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_name text := btrim(coalesce(p_name, ''));
begin
	perform private.require_admin();

	update public.search_area a
	set name = v_name,
		center_lat = p_center_lat,
		center_lng = p_center_lng,
		qasa_area = p_qasa_area,
		landlords = coalesce(p_landlords, '{}'),
		-- The admin form has no town picker: keep the town while the name stays,
		-- and link a renamed area to the largest town of its new name, as the
		-- towns migration did for areas added before the picker.
		town_id = case
			when a.name = v_name then a.town_id
			else (
				select t.id from public.town t
				where lower(t.name) = lower(v_name)
				order by t.population desc
				limit 1
			)
		end
	where a.id = p_area;

	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
end;
$$;

revoke all on function public.admin_update_search_area(uuid, text, double precision, double precision, text, text[])
	from public, anon;
grant execute on function public.admin_update_search_area(uuid, text, double precision, double precision, text, text[])
	to authenticated;
