-- Commute time as a scoring factor (spec 6, 7.8; issue #99).
--
-- Each member picks the places their commute counts to (none means all of
-- the household's own places), a travel mode, and a target and maximum time:
-- the commute sub-score is 1 at or below the target, falling to 0 at the
-- maximum, averaged over the chosen places. The weight is the existing
-- user_preferences.weight_commute (default 0, so no score changes until a
-- member turns it up). commute_minutes() returns the cached travel times
-- (public.commute_time) a member's score needs, one row per listing.
--
-- Safe to apply while the current app runs: four new columns with defaults
-- and one new function. Nothing the current app reads or writes changes.

alter table public.user_preferences
	add column commute_mode text not null default 'cycling'
		check (commute_mode in ('walking', 'cycling', 'driving')),
	add column commute_target_min smallint not null default 15
		check (commute_target_min between 1 and 180),
	add column commute_max_min smallint not null default 45
		check (commute_max_min between 2 and 240),
	add column commute_place_ids uuid[] not null default '{}'
		check (cardinality(commute_place_ids) <= 40 and array_position(commute_place_ids, null) is null),
	add constraint user_preferences_commute_range_check
		check (commute_max_min > commute_target_min);

comment on column public.user_preferences.commute_place_ids is
	'Places the commute factor counts to (spec 6); empty means all of the household''s own places.';

-- The travel times by p_mode from each listing to the chosen places (all
-- visible own places when p_places is empty), one row per listing, for the
-- listings in p_listings or all of them. Minutes are null where there is no
-- route. Security invoker: members only see their own household's rows
-- (RLS on commute_time and place); the server uses it with the secret key
-- for alerts, passing the listings of one household.
create function public.commute_minutes(
	p_mode text,
	p_places uuid[] default '{}',
	p_listings uuid[] default null
)
returns table (listing_id uuid, minutes numeric[])
language sql
stable
security invoker
set search_path = ''
as $$
	select c.listing_id, array_agg(c.minutes order by c.place_id)
	from public.commute_time c
	join public.place p on p.id = c.place_id
	join public.listing l on l.id = c.listing_id and l.household_id = p.household_id
	where c.mode = p_mode
		and not p.hidden
		and case
			when cardinality(coalesce(p_places, '{}')) > 0 then c.place_id = any (p_places)
			else not p.is_default
		end
		and (p_listings is null or c.listing_id = any (p_listings))
	group by c.listing_id;
$$;

revoke all on function public.commute_minutes(text, uuid[], uuid[]) from public, anon;
grant execute on function public.commute_minutes(text, uuid[], uuid[]) to authenticated, service_role;
