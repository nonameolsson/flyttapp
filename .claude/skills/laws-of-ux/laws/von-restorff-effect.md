# Von Restorff Effect

When several similar things are present, the one that differs is the one noticed and remembered. Also called the isolation effect.

## Apply

- Make the one thing that must be noticed visually different: the primary action, the critical warning, the selected item.
- Keep the distinction rare: one primary per screen. If several things are emphasised, none is.
- Keep emphasis looking like part of the product; an item made too loud can be mistaken for an ad and ignored.
- Differ in more than colour: shape, weight, icon or words too, for colour-blind people and for WCAG 1.4.1.
- Use motion for emphasis sparingly, inside `@media (prefers-reduced-motion: no-preference)`.

## Look for

- Several elements on a screen competing as "the" emphasis (more than one primary button, several bright badges, many bold lines).
- The primary action styled the same as secondary ones.
- A destructive action styled more prominently than the safe one in a confirmation.
- State told by colour alone (red and green dots with no text, icon or shape difference).
- Animation used to draw attention with no reduced-motion handling.
- Ads or promotions styled to be the most distinct thing, above the person's task.
- An emphasised item styled like a promotion (a bright banner, a badge, an image-like card), so people skip it as an ad (see Selective Attention).

## Severity

- **High**: the emphasised element is the wrong one (a destructive action stands out over the safe one); state told by colour alone where misreading it matters.
- **Medium**: no element stands out, or several do, so the main action is not clear.
- **Low**: emphasis that could be stronger or calmer.

## Not a violation

- A deliberately prominent destructive action when deletion is the point of the screen (a "Delete account" page), provided it is confirmed.

## Further reading

- [Von Restorff Effect on Laws of UX](https://lawsofux.com/von-restorff-effect/): the law, its origin, and the research behind it.
- [Understanding WCAG 2.2: Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)
- [Von Restorff effect](https://en.wikipedia.org/wiki/Von_Restorff_effect), Wikipedia
