# An admin can correct a fetched home's address and position

Date: 2026-12-30. Status: 🟡 Default. Affects: §5, §7.8, §10.

Two homes in Simrishamn got no position. OpenStreetMap, which the address
lookup builds on, has one of the streets without any house numbers, and the
other home's building as "18-20".

- A building with several numbers now counts for each of them. A match on the
  street alone still does not count: a wrong pin is worse than none.
- What the map does not have, an admin gives, with coordinates copied from a
  map app. It is an admin's task and not a member's, since a fetched home is
  the same in every household.
- The correction is kept on the listing (`listing.corrected_*`) beside the
  address the source gave, so the hourly fetch cannot overwrite it, and it
  goes when the source gives another address.
- Asking a second geocoder (Nominatim) would find more addresses. Its usage
  policy discourages periodic requests, so that is left for the household to
  decide.
