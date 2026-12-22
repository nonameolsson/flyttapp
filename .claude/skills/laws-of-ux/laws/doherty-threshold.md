# Doherty Threshold

People stay productive when the system answers within about 400 ms. Past that, attention drifts and they lose the thread of the task.

## Apply

- Acknowledge every input within 100 ms: a pressed state, a toggle that flips, a row that appears. Set the pending state in the handler, before the request, and mark the button busy while it runs.
- Aim for the result within 400 ms. When it will take longer, show that work is happening: a skeleton or spinner past about 1 s, a progress bar with an estimate past about 10 s. A progress bar makes a wait easier to bear even when its pace is not exact.
- Improve perceived performance: show what is ready first, use skeletons shaped like the content, and update optimistically when the action rarely fails (a like, a reorder, a toggle), rolling back with a message when it does.
- Keep layout stable while loading: reserve space with fixed dimensions or `aspect-ratio`, so nothing jumps.
- Keep UI transitions short (about 150–300 ms); never make the person wait for an animation.
- Load what the first view needs first; defer the rest.

## Look for

- A click that starts a request with no immediate change on screen. In code: an `await fetch(...)` (or similar) before any state change or pending flag, a button with no disabled or busy state while its request runs.
- No loading state for data that takes more than a second (a blank area, or stale data with no sign it is refreshing).
- A spinner with no end for a task that takes more than about 10 s, where progress or an estimate is known.
- Layout shift as content arrives (images without dimensions, lists that push the page down).
- Animations or transitions over about 400 ms on frequent actions; debounce delays over about 300 ms on search-as-you-type.
- Polling or refresh intervals that leave visible state stale for longer than the person would expect.

## Severity

- **High**: no feedback at all on an action, so the person clicks again and double-submits, or thinks it failed.
- **Medium**: a wait over 1 s with no loading indication; layout shift that moves a target under the pointer.
- **Low**: a slow transition; a spinner where a skeleton would set better expectations.

## Not a violation

- A deliberate delay that protects the person (a hold-to-confirm on a destructive action, an undo window).
- Work that is genuinely long and already shows clear progress.
- A short, visible pause before a result that people expect to take effort (a search across many sources, a security check), when it makes the result more trusted. Keep it short and honest about what is happening.

## Further reading

- [Doherty Threshold on Laws of UX](https://lawsofux.com/doherty-threshold/): the law, its origin, and the research behind it.
- [Response Times: The 3 Important Limits (Nielsen Norman Group)](https://www.nngroup.com/articles/response-times-3-important-limits/)
- [The importance of percent-done progress indicators for computer-human interfaces](https://www.researchgate.net/publication/234791131_The_importance_of_percent-done_progress_indicators_for_computer-human_interfaces), Brad A. Myers, 1985
