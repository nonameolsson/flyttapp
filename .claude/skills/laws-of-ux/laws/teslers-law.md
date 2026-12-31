# Tesler's Law

Every system has some complexity that cannot be removed, only moved. The question is who carries it: the system or the person.

## Apply

- Let the system carry what it can know or infer: detect the country, prefill the known address, compute the derived value, pick the sensible default, and keep input across errors.
- Ask the person only for what only they know.
- Hide necessary complexity behind defaults and an advanced section, not by removing the control people sometimes need.
- Design for real people, not an idealised rational user: people skim, misclick and take detours.
- When simplifying, check where the complexity went. If it moved onto the person (more steps, more memory, more support requests), the simplification failed.

## Look for

- A form that asks for something the system already has or can derive (the city after the postcode, the card type after the number, a repeat of an email already on the account).
- Settings that expose implementation choices people cannot judge (a cache size, a protocol, an id format) without a safe default.
- A "simple" mode that removes a capability people need, so they leave the product to do it.
- Configuration that must be written by hand where the system could offer a picker or detect the value.
- Error recovery left to the person (re-enter everything after a failure) where the system could keep the input.
- A flow that only works if people read every word, never misclick and always take the best path.

## Severity

- **High**: the person must supply something they cannot know or find, so the task stops; input is lost on error.
- **Medium**: the person types or decides what the system could have filled; no safe defaults on technical settings.
- **Low**: a value that could be prefilled but is quick to type.

## Not a violation

- Asking for confirmation of an inferred value when a wrong guess would be costly; show the guess as a default the person can change.

## Further reading

- [Tesler's Law on Laws of UX](https://lawsofux.com/teslers-law/): the law, its origin, and the research behind it.
- [Tesler's Law: Shift Complexity to Simplify UX](https://www.nngroup.com/videos/teslers-law/), Nielsen Norman Group
