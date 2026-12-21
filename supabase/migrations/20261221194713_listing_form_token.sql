-- The manual entry form names the source of a listing by a one-time token
-- from the form, so a form sent twice (a double tap before the page has
-- loaded, a resent request, the back button) cannot add the same home twice:
-- the second source hits the existing unique key (household_id, source,
-- external_id), and the app removes its listing and opens the first one.
--
-- Members could already add manual and Facebook sources to their own manual
-- listings (the policy "Members can add sources to manual listings" still
-- limits which); now they may also choose that source's external_id. The
-- server only sends "form:" and a UUID. Fetched sources are unaffected.

grant insert (external_id) on public.listing_source to authenticated;
