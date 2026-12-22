# Mental Model

People carry a simplified picture of how a system works and act on it. A UI that matches that picture is easy; one that contradicts it causes errors.

## Apply

- Use the person's own words for things and actions, one name per concept, not the system's internal names.
- Make each control's effect predictable from how it looks: a toggle applies at once; a form waits for Save. Use one save model per form, and say it ("Changes save automatically").
- Show the state the system is really in, truthful and current, so the person's picture stays right.
- Keep labels and metaphors honest: a trash can can be emptied and restored from; an archive is not deleted.
- Learn the model from people (interviews, support questions) rather than assuming yours is theirs.

## Look for

- Labels or headings that use internal or technical names (table names, API fields, status codes) instead of the person's words.
- The same concept named two ways, or two concepts sharing one name.
- Toggles that need a Save to take effect, or form fields that save instantly without saying so.
- Actions whose effect differs from what the label or icon suggests (Close that deletes, Archive that cannot be undone).
- A displayed state that lags or differs from the real one (shows "Running" after a crash).
- The same item shown with a different state, or with none, on different views of the same data (a list says it needs you; a table row for it is blank).

## Severity

- **High**: the UI implies the wrong effect or state, so people act wrongly (lose data, believe something saved or ran when it did not).
- **Medium**: internal jargon or inconsistent names make people translate as they go; mixed save models in one form.
- **Low**: names that could match the person's words more closely.

## Not a violation

- A deliberate new model, taught where it first appears, when the old model would mislead (for example, explaining that a "draft" pull request is not yet reviewed).

## Further reading

- [Mental Model on Laws of UX](https://lawsofux.com/mental-model/): the law, its origin, and the research behind it.
- [Mental Models in User Experience Design](https://www.nngroup.com/articles/mental-models/), Nielsen Norman Group
