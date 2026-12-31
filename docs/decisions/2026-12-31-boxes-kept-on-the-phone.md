# The moving boxes are kept on the phone during the move

Date: 2026-12-31. Status: ✅ Decided. Affects: §7.19, §9, §10.

Until now no page or data was ever kept on the device. The boxes are the one
exception: a cellar or a stairwell has no reception, and a phone may close the
app between two trips to the car.

- Kept from two days before the move, and whenever ticking off or unpacking is
  open. Not before: there is a connection while packing at home.
- What is kept is what the page shows, without photos and without email
  addresses, in the browser's own storage. The service worker still keeps only
  the app's own files.
- Removed after 30 days, and as soon as the sign-in page is opened, as whoever
  comes there may be someone else. Changes that are not sent yet are kept by
  the rules they already had.
- The page always says from when the boxes are, as the other phone may have
  ticked since.
- Considered and not chosen: only saying that the page should stay open. It is
  the phone that closes it, not the member.
