# Postel's Law

Be liberal in what you accept and conservative in what you send. Accept the many ways people type, paste and format input; give back output that is clear and consistent.

## Apply

- Accept every reasonable format of a value: phone numbers with spaces, dashes or a country code; dates in the local order; amounts with or without currency symbol and thousands separators; codes in either case. Normalise first (trim, strip separators, lower-case where case means nothing), then validate.
- Show back how you read a loosely formatted value ("Read as 31 March 2026"), so a misreading is caught at once instead of spreading.
- Parse pasted input generously: a pasted one-time code fills all its boxes, a pasted list fills a list.
- Use the right `type`, `inputmode` and `autocomplete` attributes so devices and browsers can help.
- Work with every way people reach the form: keyboard only, a screen reader, voice input, autofill and password managers.
- Validate on blur or submit, not on each keystroke, and name the format that works ("Use a date like 2026-03-31").
- Show output in one consistent format per kind of value across the product.

## Look for

- A field that rejects input a person would reasonably type: `pattern` attributes or regexes that forbid spaces, dashes, `+`, lower case or a trailing space.
- Errors shown while the person is still typing the first characters.
- An error that says "Invalid" without the expected format.
- Missing `autocomplete`, `inputmode` or `type` on email, phone, name, address, one-time-code and payment fields.
- Split inputs (code boxes, phone parts) that break on paste.
- The same kind of value shown in different formats on different screens.
- Search that fails on a different case, a plural, a typo or extra whitespace, where the data is small enough to match loosely.
- Loose input accepted silently and read differently from what the person meant (03/04 read as 3 April when they meant 4 March), with nothing shown back.
- A form that only works with a mouse, or whose fields defeat autofill or a password manager.

## Severity

- **High**: valid input is rejected and the person cannot tell how to make it pass, so the task stops.
- **Medium**: input is rejected until reformatted by hand; paste breaks; error messages lack the format.
- **Low**: missing autocomplete hints; inconsistent output formats.

## Not a violation

- Strict input where ambiguity would cause harm, for example an amount in a payment where a misplaced separator changes the value by 1000. Be strict, and say so in the label.

## Further reading

- [Postel's Law on Laws of UX](https://lawsofux.com/postels-law/): the law, its origin, and the research behind it.
- [Understanding WCAG 2.2: Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html)
- [RFC 9413: Maintaining Robust Protocols](https://www.rfc-editor.org/rfc/rfc9413.html), IETF: why tolerating ambiguous input silently causes harm
