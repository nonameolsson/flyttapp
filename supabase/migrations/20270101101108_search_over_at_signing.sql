-- The question whether the search is over (spec 7.19) is asked when the contract is
-- signed, before there is a moving plan to remember the answer by: it is kept by home.

alter table public.user_preferences
	add column search_asked_listing_id uuid references public.listing (id) on delete set null;

comment on column public.user_preferences.search_asked_listing_id is
	'The signed home for which the member answered whether the search is over, so it is asked once (spec 7.19).';
-- The app that is being replaced still reads and writes it; to be dropped in a later release.
comment on column public.user_preferences.search_asked_plan_id is
	'No longer used: see search_asked_listing_id.';

create index user_preferences_search_asked_listing_id_idx
	on public.user_preferences (search_asked_listing_id);

-- Whoever has answered is not asked again.
update public.user_preferences p
	set search_asked_listing_id = m.listing_id
	from public.move_plan m
	where m.id = p.search_asked_plan_id;
