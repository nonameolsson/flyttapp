# Selective Attention

People focus on what serves their goal and filter out the rest. Anything that looks like noise, or like an ad, gets ignored, and changes outside the focus go unseen.

## Apply

- Put critical information where the person is already looking: next to the action it affects, inline beside the field or item, with focus moved to it.
- Make important notices look like content, not like ads or decorative banners (banner blindness).
- Signal a change of state where it happens and in words, not only with a distant toast or a colour change (change blindness). Keep toasts for confirmations, give them time to be read, or keep a persistent log.
- Let one important change happen at a time; two changes at the same moment hide each other.
- Keep alerts rare, so the ones that appear are read.
- Announce live changes to assistive technology (`aria-live`).

## Look for

- A critical warning in a wide coloured banner at the top of the page, far from the task, or styled like a promotion.
- Status changes shown only by a colour change or a small badge elsewhere on the page.
- Toasts that disappear before they can be read, carrying information the person needs.
- Errors listed at the top of a long form, out of view of the field.
- Many alerts and badges at once, so none stands out.
- Dynamic updates with no `aria-live` region.
- Two or more changes on screen at the same moment (a list reorders while a banner appears), so the important one is missed.

## Severity

- **High**: the person misses information that changes what they should do (an error, a failed save, a stopped process).
- **Medium**: an important notice is easy to miss; a state change is visible only by colour.
- **Low**: alert fatigue from minor notices.

## Not a violation

- A cue you did not notice at first: before you report a missing one, look for a fade, a scroll shadow, a count or a badge that already gives it.
- Ambient information placed in the periphery on purpose (a sync indicator), when nothing depends on noticing it at once.

## Further reading

- [Selective Attention on Laws of UX](https://lawsofux.com/selective-attention/): the law, its origin, and the research behind it.
- [Change Blindness in UX: Definition](https://www.nngroup.com/articles/change-blindness-definition/) and [Banner Blindness Revisited](https://www.nngroup.com/articles/banner-blindness-old-and-new-findings/), Nielsen Norman Group
