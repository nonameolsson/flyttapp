# The 3D view has daylight from the windows, and painted shadows

Date: 2027-01-01. Status: ✅ Decided. Affects: §7.21.

- Inside a room most of the light comes from its own windows, from the four
  largest at most. There are always four lights, dark when they are not needed:
  with another number the phone must prepare every material again.
- On a walk the light changes little by little: in a doorway it is half of each
  room's, and on the way in from above it comes with the walls.
- The soft shadows along walls, in corners and under furniture are painted on
  (`src/lib/plan-shades.ts` says where). three.js has no such shadows worked
  out per picture for the renderer we use, and painted ones cost a phone little.
- Floors, tiles and doors shine a little and walls do not. There are no
  reflections of a room that is not the home's.
- The colours picked for a home's walls and floors are still to be recognised.
  The light's strength was set by comparing the picture with the picked colours.
- Together this adds about 2 kB to what is fetched for 3D (gzip). Lights with an
  area of their own would add about 100 kB, so they are not used.
- Not tried on a real phone. If one is slow, the lights are the first to remove.
