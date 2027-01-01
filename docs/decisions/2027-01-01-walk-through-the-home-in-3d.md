# The 3D view walks between rooms instead of jumping

Date: 2027-01-01. Status: ✅ Decided that it moves smoothly; the details are
🟡 Default. Affects: §7.21.

- The household asked for it: a jump to another room does not tell where that
  room is. Walking through the door does.
- The way is found as for carrying furniture in (`plan-way.ts`), so it keeps to
  the doors and to the middle of a hall. A walk never takes more than about
  three seconds.
- On a phone, one finger up or down still scrolls the page, as the picture
  fills most of its width. A drag that begins sideways looks around freely.
- Furniture does not stop anyone. In a small room with a large bed one would
  otherwise be shut in, and what one stands in was left out already.
- The steps ahead and back have buttons, in the place that zooming has from
  above, for those who can neither tap the floor nor use a keyboard.
- After a door one looks on into the room, and not back at the door one came
  through. Doors that are not in view are named at the picture's edge, as a
  room without a way on was where people got lost (Impeccable critique).
- The mouse wheel, moving the view sideways from above with a mouse and full
  screen are left for later (issue #402).
