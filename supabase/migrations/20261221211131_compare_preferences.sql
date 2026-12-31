-- The AI summary of a comparison (spec 7.3) weighs the homes for both members,
-- so the compare page needs the other member's score as well (spec 6: "the
-- household view can show both scores"). user_preferences stays readable by its
-- owner only: compare_preferences() returns just the columns the score is
-- computed from, for the other member of the caller's household. Alert
-- settings, quiet hours, digest and message choices are left out.
--
-- Safe to apply while the current app runs: one new function, nothing changed.

create function public.compare_preferences()
returns table (
	user_id uuid,
	weight_price smallint,
	weight_size smallint,
	weight_freshness smallint,
	weight_condition smallint,
	weight_outdoor smallint,
	weight_distance smallint,
	weight_move_in smallint,
	weight_commute smallint,
	commute_mode text,
	commute_target_min smallint,
	commute_max_min smallint,
	commute_place_ids uuid[],
	rent_min integer,
	rent_max integer,
	over_budget_pct smallint,
	include_utilities boolean,
	radius_km numeric,
	rooms_min smallint,
	rooms_max smallint,
	target_move_in date
)
language sql
stable
security definer
set search_path = ''
as $$
	select up.user_id,
		up.weight_price, up.weight_size, up.weight_freshness, up.weight_condition,
		up.weight_outdoor, up.weight_distance, up.weight_move_in, up.weight_commute,
		up.commute_mode, up.commute_target_min, up.commute_max_min, up.commute_place_ids,
		up.rent_min, up.rent_max, up.over_budget_pct,
		up.include_utilities, up.radius_km, up.rooms_min, up.rooms_max,
		up.target_move_in
	from public.profile p
	join public.user_preferences up on up.user_id = p.id
	where p.household_id = (select private.current_household_id())
		and p.id <> (select auth.uid());
$$;

comment on function public.compare_preferences() is
	'The other household member''s scoring preferences, for the compare page (spec 6, 7.3).';

revoke all on function public.compare_preferences() from public, anon;
grant execute on function public.compare_preferences() to authenticated;
