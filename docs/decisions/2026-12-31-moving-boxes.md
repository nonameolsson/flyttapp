# Moving boxes get their number on the phone, and the database settles a clash

Date: 2026-12-31. Status: 🟡 Default. Affects: §7.19, §8, §9, §10.

Issue #354.

- A box needs its number at once, to be written on it with a pen, also in a
  cellar without reception. So the phone picks the next free number, and the
  database refuses a number that is taken in the same plan.
- When both members make a box with the same number, the one that reaches the
  server last gets a new number, past the other boxes waiting on that phone.
  The page names both numbers until the member says that the box is changed.
  With reception this is rare: the phones follow each other every five seconds,
  and less often (15 seconds, then a minute) while nobody touches the page or
  changes anything. The move-in inspection does the same.
- Considered and not chosen: odd numbers for one member and even for the other
  never clash, but leave gaps, so that nobody can count the boxes. Numbers
  given only by the server need reception.
- A removed box's number is not used again while a higher one exists: a label
  may still be on something. Only a box made again with a text that was being
  written when it was removed gets its number back, if that is free.
- Eight labels per A4 of plain paper, black on white. Label sheets differ, and
  few have them at home. The code is 39 mm, so that it reads from a step away.
- What is in a box is never on its label, since anyone can read it in a
  stairwell. The code holds only the address of a page behind login.
- Which labels have been opened is kept on the device and not in the database:
  opened is not printed, and one of the two does the printing.
- `uqr` makes the code: small, MIT, without dependencies of its own.
- At most 200 boxes and 120 photos per plan.
