-- Correcting a home a member entered by hand (spec 5). Members could already
-- update the listing itself ("Members can edit manual listings"); two things
-- on the form were still out of reach.

-- The link, and with it whether the home counts as found on Facebook. Only the
-- entered source: a fetched one that was merged in belongs to its adapter.
grant update (source, url) on public.listing_source to authenticated;

create policy "Members can correct the source of manual listings"
	on public.listing_source for update to authenticated
	using (
		household_id = (select private.current_household_id())
		and source in ('manual', 'facebook')
		and exists (
			select 1 from public.listing l
			where l.id = listing_id
				and l.household_id = (select private.current_household_id())
				and l.created_by is not null
		)
	)
	with check (
		household_id = (select private.current_household_id())
		and source in ('manual', 'facebook')
	);

-- A last application day confirmed from the landlord's reply is held by a
-- trigger until closes_at_confirmed_at changes with it, so correcting the day
-- by hand has to write both. The policy limits this to homes entered by hand.
grant update (closes_at_confirmed_at) on public.listing to authenticated;
