# The app says whether a piece looks possible to carry in

Date: 2026-12-31. Status: ✅ Decided. Affects: §7.21, §8.

- A sofa that has room in the living room may still not get past the hall. The
  floor plan already has the rooms and doors that are needed to check it.
- The answer is about the way in, not whether the piece fits in the room, which
  the app still never says. It is worded as how it looks, since rooms, doors
  and heights are approximate.
- 🟡 Default: it is worked out in the browser, without AI. The piece is tried on
  a grid of 5 cm, standing, on its side and on end. Leaning it at an angle is
  not tried, so a "no" can be too careful.
- 🟡 Default: a door is 80 cm wide until a member has measured it, and the page
  says when the answer rests on that. Widths are saved apart from AI's reading
  (`plan_door`), so that a new reading does not remove them.
- 🟡 Default: a door to a balcony or patio can be the way in, with free floor outside it.
  Doors between rooms are offered only when the drawing shows no other.
- 🟡 Default: one unmeasured door is never called the narrowest of several, as all are
  the same guess.
- 🟡 Default: the stairwell, the lift and the building's door are never checked,
  and the page always says so.
