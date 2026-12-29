# Floor plans are shown as the ad has them, not turned into AI pictures or video

Date: 2026-12-29. Status: 🟡 Default. Affects: §5, §7.2.

Many ads only have photos of the outside, but a floor plan too. The app shows
that drawing on the home's page. A picture or video made by AI from the drawing
would invent what it does not say (the condition, the materials, the view), and
a home could be chosen for something it does not have.

- The plan is kept apart from the photos (`floorPlans` in the source's raw
  record), so it is never the home's picture on the feed and is not rated for
  condition.
- MKB's and Simrishamns Bostäder's plans are only on each home's own page. It is
  read once per home, at most five a run and a second apart, and once a day for a
  home without a plan. A page that cannot be read never fails the fetch.
- Simrishamns Bostäder's other photos load from an interface that asks for a
  key, so they are not fetched.
