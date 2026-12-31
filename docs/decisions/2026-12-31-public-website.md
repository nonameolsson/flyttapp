# One public page that starts the search and leads to signing up

Date: 2026-12-31. Status: ✅ Decided. Affects: §2, §7.1, §7.22, §10.

- Sign-up has been open to anyone since 2026-12-19, but a visitor met only a
  sign-in form. The spec said there was no other public face; now there is one
  page, for people looking for a rental home.
- The visitor fills in town, rooms and rent and sees example homes scored
  before giving an email address, so the page shows what a score means instead
  of describing it. Two other layouts were drawn and not chosen: one home with
  two people's scores, and one home followed from alert to contract.
- The example homes are made up and labelled. Real listings belong to their
  sources and are only for members.
- The page has an address of its own, `/welcome`, and `/` sends people there
  who are not signed in, because `/` is the feed.
- Towns and landlords are read with the secret key through one endpoint that
  gives only names and places. Opening the tables to everyone was not needed.
- Not included: prices, blog, a page per town, quotes, user numbers, visitor
  tracking.
