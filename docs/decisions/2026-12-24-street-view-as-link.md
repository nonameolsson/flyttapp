# Street view is a link to Google's, not a picture in the app

Date: 2026-12-24. Status: 🟡 Default. Affects: §7.8.

A listing with a position links to Google's Street View at the picture nearest
the home. Google's Maps URLs need no key and cost nothing, and nothing is sent
to Google until the member taps the link.

Showing the street inside the page is possible with the Maps Embed API, which
has no charge but needs a Google API key, and would load Google's own page
within the app whenever it is shown. It can replace the link later. The link
cannot say beforehand whether Google has pictures of that street.
