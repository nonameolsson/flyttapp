# The feed estimates whether the furniture has room, and never says that it fits

Date: 2026-12-31. Status: ✅ Decided. Affects: §7.2, §7.21, §8, §9.

Changes a rule from [Furniture is placed on the drawing itself](2026-12-29-furniture-on-the-floor-plan.md).

- A member had to open each home's drawing and move the furniture by hand. Most
  homes can be sorted out before that, and before a viewing is booked. The
  household chose to allow an estimate in the feed (issue #344).
- The words say that it is an estimate: "Möblerna ser ut att få plats", "Trångt
  för: Soffa", never "Passar". The page with the drawing keeps the old rule: it
  shows distances and gives no answer.
- 🟡 Default: worked out when the page loads, not stored. 60 pieces in 30 homes of
  six rooms took about 0.2 s, and 20 pieces in 100 homes under 0.1 s, on a
  development machine.
- 🟡 Default: a plan is read ahead only for a household with furniture, for homes
  that are saved or reach a member's alert threshold, and at most four an hour.
  One reading is estimated at 3 to 5 US cents: up to 7,000 tokens in (the drawing
  is at most 4,784) and 1,500 to 3,500 out, at Claude Sonnet 5.6's 2 and 10 US
  dollars per million. No real reading was measured. Four in every run would be
  3 to 5 dollars a day, which only a long backlog reaches.
- 🟡 Default: heights are shares of the drawing's height, so its shape is now kept
  with the scale and the reading. The hourly run looks it up for older drawings.
