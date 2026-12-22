# Fitts's Law

The time to reach a target grows with its distance and shrinks with its size. Small, far-away targets are slow and error-prone to hit.

## Apply

- Give every interactive target a hit area of at least 24×24 CSS px (WCAG 2.2, 2.5.8). Aim for 44×44 px on touch and for primary actions.
- Make the hit area visible: a button shape, a hover fill, or a text label next to the icon. Padding (or a `::before` hit area) helps most when people can see the target is bigger; a label both enlarges the target and explains it.
- Use a real `button` or `a`, and wrap each checkbox and radio in its `label`, so the label is part of the target.
- Put an action near where the eye and pointer already are: next to the thing it acts on, or at the end of the form it submits (repeat it there on a long form).
- Make the whole row or card clickable when it has one obvious destination, not only its title text.
- Keep primary actions in thumb reach on mobile. The screen edge only speeds a mouse at the physical edge of the screen (an OS menu bar, a full-screen app); the edge of a web page in a browser window is not one, and on touch, edge targets are slower.
- Keep destructive actions away from frequent ones (at least 8 px, better a separate region), so a near miss does no harm.

## Look for

- Icon-only buttons, close (×) buttons, checkboxes, radio buttons and inline links whose hit area is under 24×24 px. In code: `width`/`height`/`padding` on the clickable element, an `svg` of 12–16 px with no padding, a click handler on a `span` or `svg` instead of a `button` or `a`.
- A label that does not toggle its checkbox or radio (no `<label for>` or wrapping `label`).
- Targets under 24 px with less than 24 px between their centres (WCAG 2.5.8's spacing exception does not hold).
- A primary action far from the content it completes: a Save at the top of a long form only, a confirm button on the opposite side of a dialog from the focus.
- Only the text inside a row or card is clickable while the row highlights on hover.
- Delete, Discard or Sign out placed next to a frequent action with no gap.
- Menus and dropdowns that close when the pointer crosses a gap on its way to a submenu.

## Severity

- **High**: a destructive action can be hit by a near miss of a frequent one; a needed target is too small to hit reliably on touch (under 24 px with no spacing).
- **Medium**: frequent targets under 24 px; the main action far from the content; a row that looks clickable but only its text is.
- **Low**: secondary targets between 24 and 44 px on touch; slightly long pointer travel.

## Not a violation

- Small inline links inside a sentence of body text (WCAG exempts them).
- A target under 24 px whose centre is 24 px or more from every other target's (WCAG 2.5.8's spacing exception), such as a small id link alone in a 40 px table row. Measure the spacing before you report the size.
- Dense expert tables where rows are reached by keyboard and a larger hit area would cost the comparison the table exists for; note the trade-off instead.

## Further reading

- [Fitts's Law on Laws of UX](https://lawsofux.com/fittss-law/): the law, its origin, and the research behind it.
- [Understanding WCAG 2.2: Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
- [Fitts's Law and Its Applications in UX](https://www.nngroup.com/articles/fitts-law/), Nielsen Norman Group
