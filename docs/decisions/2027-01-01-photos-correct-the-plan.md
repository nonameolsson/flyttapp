# Photos suggest what is wrong on a floor plan, the household's own only when picked

Date: 2027-01-01. Status: ✅ Decided (suggestions from the ad's photos and from the household's own), 🟡 Default (how it is built). Affects: §7.21, §8, §9, §10.

- This changes
  [an earlier decision](2026-12-30-materials-in-3d.md): the household's own photos
  from a viewing were never sent to AI. The household asked for them to be used
  here, as they often show a wall that the ad does not.
- A member picks the photos each time, six at most, and the page says where they
  are sent before the button. No setting turns it on for good, nothing else in
  the app sends such a photo, and nothing about them is saved.
- AI suggests and a member decides, one suggestion at a time with the photo
  beside it. A photo is easily put in the wrong room or seen from the wrong side,
  and a plan that was corrected wrongly looks as sure as one that is right.
- A yes only changes the draft of the correction by hand. So there is one undo,
  one save and one place where corrections are kept.
- AI gives a wall and a rough place, never a size. A window gets the usual width,
  and the page says so.
- The larger model is used: seeing that a photo and a plan disagree takes more
  judgement than reading either of them.
- It runs when a member asks, not in the hourly run. It is a costly question, and
  few homes get as far as having their plan corrected.
- A no is kept for the household, and can be taken back.
- Not tried with the real model or on real homes: no key was at hand where it
  was built. How often it is right should be counted on a few homes before it is
  relied on.
