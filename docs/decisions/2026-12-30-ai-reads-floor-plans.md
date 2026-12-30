# AI suggests a floor plan's scale and rooms, and a member checks them

Date: 2026-12-30. Status: ✅ Decided. Affects: §7.21, §8, §9, §10.

The household chose to build a 3D view in two steps: first AI reads the scale and
the rooms on the furniture page, then the rooms are shown in 3D.

- 16 real plans were read by Claude Haiku 5.5 and Claude Sonnet 5.6, once each,
  and compared with walls measured by hand. Both found every scale (10 of 10
  within 5 %) and invented none. Of 60 room lengths, Haiku had 32 within 5 %
  and Sonnet 51; Haiku was more than half a metre off on 10 of 48, Sonnet on
  none (at worst 30 cm). So plans are read by Sonnet, a new model tier in `ai.ts`.
- The test asked for positions as shares of the picture. The app asks for pixels
  and states the picture's size, as Anthropic's guide advises, and turns them
  into shares itself. The app's own request has not been tried on real plans.
- A reading is a suggestion: the scale counts once a member saves it, and
  rooms can be corrected. Each plan is read once, when a member first opens the
  page, at an estimated 1 to 2 US cents.
- L-shaped rooms, doors and windows were not measured in the test. Rooms are
  rectangles for now; doors are saved for the 3D view.
