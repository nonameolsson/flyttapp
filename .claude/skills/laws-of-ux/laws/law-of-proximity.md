# Law of Proximity

Things that are near each other are seen as belonging together. Spacing is grouping.

## Apply

- Put less space inside a group than between groups: a label closer to its field than to the field above (for example 4–8 px label to field, 24 px or more between groups of fields).
- Place an action next to the thing it acts on, and error text directly under its field.
- Use a spacing scale with clear steps, so "inside a group" and "between groups" are visibly different.
- Keep a heading closer to the content below it than to the content above.
- Where a border or background also groups the same elements, Common Region wins over spacing; file a conflict between the two once, under Common Region.

## Look for

- Labels equidistant between two fields, or closer to the wrong field.
- Headings with equal space above and below, so they float between sections.
- Uniform spacing everywhere, so groups do not read as groups.
- An action button closer to an unrelated element than to its target.
- Help or error text placed closer to the next field than to its own.
- Spacing values in CSS that do not follow the project's scale (one-off margins).

## Severity

- **High**: proximity groups an action or label with the wrong item, so people act on the wrong thing.
- **Medium**: groups are unclear because spacing is uniform; headings float.
- **Low**: spacing inconsistent with the scale but readable.

## Not a violation

- Dense tables where rows rely on alignment and rules rather than spacing.

## Further reading

- [Law of Proximity on Laws of UX](https://lawsofux.com/law-of-proximity/): the law, its origin, and the research behind it.
- [Proximity Principle in Visual Design](https://www.nngroup.com/articles/gestalt-proximity/), Nielsen Norman Group
