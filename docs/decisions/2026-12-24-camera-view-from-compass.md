# The camera view places homes by position and compass, not with WebXR

Date: 2026-12-24. Status: 🟡 Default. Affects: §7.8, §10.

The camera view lets a member point the phone at the surroundings and see the
homes for rent there. Real augmented reality on the web (WebXR's
`immersive-ar`) works in Chrome on Android but not in Safari on iPhone, so the
view lays signs over the ordinary camera picture, placed from the phone's
position and compass. That works on both, adds no dependency and needs
nothing from the server.

The price is precision: a phone's position is off by some metres and its
compass by some degrees, so a sign shows the direction of a home and not the
exact house. The view says how far each home is, lets the member drag the signs
into place, and gives no direction to a home closer than the position is exact.
An app from an app store could use the phone's own augmented reality and be more
exact; that is a different product and was not chosen.
