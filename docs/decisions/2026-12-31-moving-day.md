# Boxes are found by letter, scanned in the app and ticked off at each end

Date: 2026-12-31. Status: 🟡 Default. Affects: §7.19, §7.21, §8, §9, §10.

Issues #378, #379 and #355.

- Friends carry most boxes, and have no login. So the label itself says where a
  box goes: a large letter and the name of a tape colour, the same on the door.
- The database gives the letter, not the phone: two phones without reception
  could otherwise print the same letter for two rooms. It never changes, also
  when the room is no longer used, as it may be on a printed label.
- The tape is said in words, as the labels are black on white. The household
  picks a colour it has; the app never picks one.
- Two labels per box: a stacked box hides one of its sides.
- Labels printed in advance make no boxes. Empty boxes would fill the list and
  count as left behind on moving day.
- The scanner uses the browser's own reader where there is one. Safari has
  none, so there `jsqr` does it (Apache 2.0, no dependencies), loaded only when
  the scanner opens. It has not been changed for years, and reading QR codes has
  not either.
- A code is known by the home's id in it, not by the site's address: a label
  printed from staging or an older address still works.
- Ticks are columns on the box, and furniture has a row of its own per plan, as
  the same sofa moves again next time.
- The first tick counts. Ticked in the new home is also out of the old one, and
  taking that back takes both back. Taking back says which ticks the member saw,
  so that a change sent late never removes a newer tick.
- Considered and not chosen: ticks as a log of events. Nobody needs the history
  of a box, and two dates answer what is missing.
- Helpers cannot tick yet: that comes with their link (#356).
