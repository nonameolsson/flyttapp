# Chunking

Breaking information into small, meaningful groups makes it easier to scan, understand and remember.

## Apply

- Split long text with headings, short paragraphs and lists.
- Split long forms into labelled sections or steps of related fields (contact, address, payment).
- Format numbers and codes in groups for display (a card number in fours, a phone number by its local pattern), and keep the raw value for copying.
- Group a dashboard's data by the question each group answers.
- Make each chunk visibly one unit: spacing, a heading, or a shared region.

## Look for

- Walls of text: paragraphs of more than about five lines, pages with no subheadings.
- Long forms as one flat column of unrelated fields.
- Numbers, ids, keys or codes shown as one unbroken string.
- Data shown as one long list where natural groups exist (by status, date, owner).
- Groups that exist in the markup but are not visible (no spacing or heading between them).

## Severity

- **High**: the person misreads or mistypes a long unbroken value they must act on.
- **Medium**: dense unstructured text or flat long forms that slow the task.
- **Low**: lists or data that would read faster grouped.

## Not a violation

- Values that must be copied exactly, where grouping with spaces would break the copy. Group visually with CSS (letter spacing, `<span>` gaps) and keep the copied text raw.

## Further reading

- [Chunking on Laws of UX](https://lawsofux.com/chunking/): the law, its origin, and the research behind it.
- [How Chunking Helps Content Processing](https://www.nngroup.com/articles/chunking/), Nielsen Norman Group
