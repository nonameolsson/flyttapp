# Law of Similarity

Things that look alike are seen as alike: as one group, or as having the same function.

## Apply

- Style things that do the same thing the same way: every link looks like a link, every button like a button.
- Give interactive elements a distinct affordance beyond colour (an underline or a shape), so links stand apart from body text.
- Style things that do different things differently: a clickable tag must not look like a static label.
- Use one look per state (selected, disabled, error) across the product, from shared tokens and components.

## Look for

- Clickable and non-clickable elements that look the same (static text in the link colour, buttons styled like labels, tags that are sometimes filters and sometimes not).
- The same action styled differently on different screens.
- Two different states sharing one look (disabled and secondary buttons that look the same; "error" and "deleted" both red).
- One-off colours, radii or font sizes in CSS where a shared token exists.
- Icons from different families or weights mixed in one set.

## Severity

- **High**: people cannot tell what is interactive, or confuse two states with different meanings.
- **Medium**: the same action looks different across screens; interactive and static elements share a style.
- **Low**: small inconsistencies in radius, weight or icon style.

## Not a violation

- A deliberate difference that marks emphasis (see Von Restorff Effect), used once.

## Further reading

- [Law of Similarity on Laws of UX](https://lawsofux.com/law-of-similarity/): the law, its origin, and the research behind it.
- [Similarity Principle in Visual Design](https://www.nngroup.com/articles/gestalt-similarity/), Nielsen Norman Group
