# An application is followed up after a week, and every page asks on the same day

Date: 2027-01-01. Status: 🟡 Default. Affects: §7.3, §7.6, §7.7.

- **A week, and once more after another.** Each member can pick 3 to 14 days,
  or never. This replaces the two weeks of silence in
  [På gång says how each home stands](2027-01-01-under-way-says-more.md): the
  reminder, the home's page and På gång share one rule
  (`src/lib/follow-up.ts`), so a notice never opens a page that has nothing to
  ask.
- **A letter starts the days over.** Before, På gång went on asking after the
  household had written again.
- **Waiting is an answer too.** It is saved on the home for the whole
  household (`listing.kept_waiting_at`), so one member's answer also quiets the
  other's reminder. It says when the question comes back, and has an undo.
- **Three answers on the home's page**, after a Laws of UX audit: write again,
  what the landlord answered, or wait. "It came to nothing" stands right below
  them, among the steps, and is not repeated on the card. På gång has no steps,
  so it is an answer there.
- **In the morning**, when the landlord can be reached, as for an offer.
- **Never for a home let by queue time**, where silence is how it works.
