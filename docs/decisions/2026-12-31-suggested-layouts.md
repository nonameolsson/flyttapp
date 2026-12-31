# The app suggests ways to furnish a room, by rules

Date: 2026-12-31. Status: ✅ Decided. Affects: §7.21.

Follows [the home in 3D](2026-12-30-home-in-3d.md) and
[sun and windows in 3D](2026-12-30-sun-in-3d.md).

- It is easy to see that a bed has room and hard to see where it is best. The
  app now shows two or three ways to place the household's furniture in a room.
- Rules, not AI: it is geometry, costs nothing, sends nothing anywhere, and the
  same room and pieces always give the same answer.
- 🟡 Default: the measurements come from the drawings in the consultation draft
  of Swedish Standard SS 91 42 21
  (<https://tilrf.se/wp-content/uploads/2024/04/ftSS-914221_2019.pdf>), as the
  standard itself is sold. The lowest of its three levels is used, since many
  rooms in older homes do not reach the others. The way to walk (about 70 cm,
  the standard has 80 past furniture) and the free floor by a door (80 cm) are
  our own.
- 🟡 Default: a member can also tick pieces that stand in another room, as new
  pieces are first put in the largest one. Pieces that are not ticked stay.
- 🟡 Default: a piece that is in the way is named, and can be left out in one
  tap. The search is limited by a number of tries, not by time, so that a slow
  phone gets the same answer. "In the way" is therefore no proof.
- Layouts that nobody would choose (a desk chair away from its desk, a TV that is
  not opposite the sofa, no room in front of the sofa) are shown only when there
  is nothing else, and what is not so good about a suggestion is said beside it.
- 🟡 Default: a sofa at least 140 cm deep, or called a corner sofa and that deep,
  is an L. Its short part is at the end nearest a wall, since a member gives only
  its width and depth; the page says so.
- Work on a suggestion is kept in the browser tab only, never on the server.
- It does not use the feed's estimate (#344), which only asks whether pieces
  have room and keeps no floor to walk on.
