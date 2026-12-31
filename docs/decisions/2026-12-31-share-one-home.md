# One home's page can be shared with anyone by link

Date: 2026-12-31. Status: 🟡 Default. Affects: §7.3, §8.

- Share on a home's page gives a link to a page with only that home, which
  opens without an account. Before, someone outside the household could only be
  sent the original ad, which may be gone or need a login.
- The link is a shortlist of one, marked `whole_home`, not a table of its own:
  the token, expiry, revoking, counted openings and data download already exist
  there, and the household turns off all such links in one place.
- It is made at one tap, without a form. A greeting can be written afterwards,
  under Shared links, so that the reader learns who sent it; the page itself
  never names a member. It lasts 30 days, and sharing the home
  again extends the link that works, so there is only one to turn off.
- The page shows only what the ad says. The database function
  `shared_shortlist()` names each field. The ad's text is left out when a member
  entered the home, since a pasted text can hold other people's words or details.
- Shared lists made earlier show no more than they did, but the rent now has its
  currency there too. The page that lists the links is called Shared links
  ("Delade länkar"), and a link is turned off ("Stäng av"), not revoked.
