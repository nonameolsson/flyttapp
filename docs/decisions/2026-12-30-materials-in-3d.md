# The home in 3D gets its materials from the ad's photos

Date: 2026-12-30. Status: ✅ Decided (materials from the ad's photos), 🟡 Default (how it is built). Affects: §7.21, §8, §9, §10.

This adds to [A home is shown in 3D from its floor plan's rooms](2026-12-30-home-in-3d.md),
which asked nothing more of AI than the rooms and doors.

- AI only names what it sees: the kind of floor and walls, their colours and the
  kitchen's colours. The app draws the boards, tiles and cupboards itself. So there is
  still no AI-made picture, and the walls and sizes are the floor plan's.
- It is a question of its own, not part of the condition rating (§6), which also reads
  the ad's photos. That rating is made for every home in the hourly run, by the small
  model and from four photos. This one needs the floor plan's rooms and more photos, and
  only for the few homes that someone opens in 3D.
- Claude Sonnet is used, as for the floor plan: it has to place each photo in the right
  room and measure the worktops on the drawing.
- Worktops are shown only where the floor plan draws them, never placed from a photo.
- A room that no photo shows stays neutral and is named on the page, rather than being
  guessed from the others.
- Colours in photos shift with the light, and two bedrooms are easily mixed up, so a
  member can correct every surface and swap two rooms.
- A correction is kept per room and laid over AI's reading, not saved as a copy of the
  whole home. So two members can correct a room each, a room keeps its look when the
  rooms are changed, and AI's reading can be taken back.
- Only the ad's photos are used. The household's own from a viewing are not sent to AI:
  that would be a choice of its own.
  (Changed for comparing with the floor plan: see
  [the later decision](2027-01-01-photos-correct-the-plan.md). Materials still use
  only the ad's.)
- Not tried on real homes yet: the app's model could not be called where this was built.
