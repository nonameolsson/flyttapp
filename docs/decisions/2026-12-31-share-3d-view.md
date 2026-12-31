# The 3D view can be shared by link

Date: 2026-12-31. Status: 🟡 Default. Affects: §7.21, §8, §10.

- A member can send a home's 3D view to someone without an account (issue
  #350). The link has tables of its own beside `share_link` and `shortlist`,
  since it shows neither finances nor facts about homes.
- The public page reads one database function, `shared_model()`. What it may
  show is picked in one place, `private.model_payload()`, which the sender's
  preview uses too.
- The page never gets the address, rent, notes, scores, statuses, member names,
  the ad's photos or the drawing. The drawing's shape is saved with the link
  when it is made, because the 3D view needs it and the page never sees the
  drawing.
- The sun is left out. It needs north and the home's position, and the position
  would tell where the home is.
- The link shows the home as it is now, not as it was when the link was made,
  and the form says so. A copy would leave old furniture in links already sent.
- A link to the ad is off until the sender ticks it, since the ad often has the
  address, the rent and photos.
- The sender can write a greeting, as for a shared list. The page never names a
  member by itself, so the greeting is how the reader learns who sent the link.
- Stepping into a room faces the way that shows the most openings, also in the
  member's own 3D view, so that there is a way on to tap.
- Openings are counted as for shared lists: a link preview's fetch is not
  counted, and the page tells the reader that the sender sees when it is opened.
