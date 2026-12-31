# Working Memory

The short-term store that holds and works on information during a task. It holds about 4 ± 1 chunks, and they fade within 20–30 seconds unless rehearsed, so a UI should not ask people to carry things in their heads.

## Apply

- Prefer recognition to recall: show the options, the earlier answers, the item being acted on, and name it in every confirmation ("Delete invoice 1042?").
- Keep what a person needs for a decision on the same screen as the decision, next to the input that needs it.
- Let people compare side by side instead of flipping between pages.
- Carry context forward through a multi-step flow: a summary of earlier steps, the name of the item being edited.
- Offer copy buttons and autofill for codes, ids and links, so nothing is transcribed by hand.
- Show where people have been: visited links, recently used items, breadcrumbs.

## Look for

- A step that asks about something shown only on an earlier step (a confirmation that does not name what it confirms, a code shown on one screen and asked for on the next).
- Comparisons that require switching tabs or pages.
- Dialogs that cover the information the person needs to answer them.
- Ids, tokens or long strings the person must copy by hand, with no copy button.
- Instructions given once at the top of a long flow, then needed later.
- Visited and unvisited links styled the same where it matters.
- Deep pages with no breadcrumbs or other sign of where the person is and has been.

## Severity

- **High**: the person must remember a value correctly to complete the task, and a mistake is costly (a confirmation that does not name the item to delete).
- **Medium**: the person must flip between screens to compare or recall.
- **Low**: missing copy buttons on rarely used values; missing visited styles.

## Not a violation

- A secret the person is meant to remember (a password); the UI should still offer a password manager path.

## Further reading

- [Working Memory on Laws of UX](https://lawsofux.com/working-memory/): the law, its origin, and the research behind it.
- [Working Memory and External Memory](https://www.nngroup.com/articles/working-memory-external-memory/), Nielsen Norman Group
