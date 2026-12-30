# AI marks the built-in wardrobes, and 3D draws them

Date: 2026-12-30. Status: ✅ Decided. Affects: §7.21, §8.

Follows [Space that no room has is joined to a room in 3D](2026-12-30-space-between-rooms-in-3d.md).

- Wardrobes were shown as open floor, and a block two deep was left as a hole.
  AI was never asked about them. Now the same reading marks each row outside
  the kitchen and the room it opens into.
- The household chose Claude Sonnet, the model that reads plans already. On 10
  real plans with 27 rows, marked by hand, it found 26 and Opus 27, and neither
  made any up. Opus costs twice as much per token. One run each, through Claude
  helpers with the app's instructions, not through the app.
- A row outside every room's rectangle gets floor of its own, up to the room it
  opens into, with a wall towards the other. A door never leads into a wardrobe.
- 🟡 Default: plans that were read before are read once more, and only what is
  missing is added, so a member's rooms and scale never move.
- 🟡 Default: a member cannot correct wardrobes yet. Rooms and drawn furniture
  can be corrected, so this can follow if AI is wrong too often.
