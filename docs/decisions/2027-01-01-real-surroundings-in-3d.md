# The windows in 3D look out on the real surroundings when enough is known

Date: 2027-01-01. Status: ✅ Decided. Affects: §7.21, §8, §10.

Until now every home in 3D had the same drawn sky and trees outside its windows
([whole windows in 3D](2027-01-01-whole-windows-in-3d.md)). The household wanted the real
surroundings. They are now drawn from OpenStreetMap, but only when the building, the floor and
north are known; otherwise the drawn view stays and the app asks for what is missing. A wrong
floor or a north that is a quarter of a turn off gives a view that looks just as true as the right
one, and could make a household choose the wrong home.

- **Data.** Outlines of houses were there in all eight places that were checked, but heights
  only for about nine houses in ten in central Stockholm, one in seven in Simrishamn and none in
  the smallest towns. Houses with a guessed height are therefore grey. The sea is in no outline in
  Overpass, so water comes from OpenFreeMap's tiles.
- **Not chosen.** Google's 3D maps are not offered in the EEA. Lantmäteriet's laser data would
  give trees and heights, but needs an ordered access and has rules for personal data; it can
  be added later.
- **Two small dependencies**, `@mapbox/vector-tile` and `pbf`, read the tiles on the server. The
  map already brought both.
- **The shared 3D link keeps the drawn view**, as the real one would show where the home is.
