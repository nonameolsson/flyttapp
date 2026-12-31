# Measurements from the viewing correct the floor plan, and are saved on their own

Date: 2026-12-31. Status: 🟡 Default. Affects: §7.15, §7.21, §8.

- A floor plan's sizes are read by AI and approximate. A few real lengths make
  them right where it matters, and the viewing is when a member can take them,
  so the fields are on the viewing page and use its queue for poor reception.
- The measurements have a table of their own instead of changing the rooms that
  AI read or a member corrected. The corrected plan is worked out each time, so
  removing one brings back what was there, and a rule can be changed later
  without repairing saved rooms.
- One wall is enough: it sets the scale for the whole home. With several, the
  scale comes from the largest group that agrees, so one badly drawn room does
  not change the others.
- A length far from the rest is more often a slip than a wrong drawing, so the
  app asks before it uses it. The limits (30 cm and 8 %; 50 cm and 25 % for the
  first) come from the test of AI's readings, where no wall was more than 30 cm
  wrong.
- An answer belongs to one side of a room, so adding the length does not take
  back a width that was confirmed.
- Two members with a phone each can measure the same wall. Lengths up to 3 cm
  apart count as the same; past that the page asks instead of keeping the last.
- In 3D a measured room has a tick beside its name instead of the word: a wider
  name had no space on the floor and pushed other rooms' names away.
- The doors' widths are measured on the same page, folded under the rooms, and
  saved in `plan_door`, which "Går den in?" already reads. A width does not
  correct the drawing, so it is never questioned, only when both members have
  measured the same door.
- Not included: measuring with the camera.
