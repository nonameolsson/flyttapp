# Jakob's Law

People spend most of their time in other products, so they expect yours to work the same way. Familiar patterns let them use what they already know.

## Apply

- Use the conventions of the platform and the genre: the logo top-left links home, search looks like search, a gear means settings, × closes. Use conventional icons only for their conventional meanings.
- Keep standard keyboard behaviour: Tab moves focus, Enter submits, Esc closes a dialog or menu, arrow keys move within lists and menus, Cmd/Ctrl+K or `/` opens search where the genre uses it. Dialogs trap focus and return it when they close; browser shortcuts keep working.
- Use native controls with their native behaviour: `a href` navigates, `button` acts, checkboxes toggle.
- When you change a convention, do it for a clear gain, and keep the old path working for a while.

## Look for

- Links that act like buttons or buttons that navigate (a `button` that changes the URL, an `a` with no `href` that runs code), breaking open-in-new-tab and back.
- Esc that does not close a dialog, popover or menu; focus not trapped in a modal or not returned afterwards.
- Familiar icons used for unfamiliar actions (a floppy disk that does not save, a trash can that archives with no undo).
- Placement that defies the genre: the primary action of a dialog in an unusual spot for the platform, search hidden in a menu in a content site.
- Custom scrolling, custom context menus or hijacked keyboard shortcuts (Cmd+F, Cmd+S) that break browser behaviour.
- The back button that leaves the app instead of closing a drawer the person thinks of as a page (when the drawer has its own URL).

## Severity

- **High**: a convention is broken so that people lose work or cannot leave a state (Esc does nothing in a modal with no close, back exits a half-filled form).
- **Medium**: familiar icons or controls behave unexpectedly; links and buttons swapped.
- **Low**: placements that differ from the convention but are easy to find.

## Not a violation

- A product-specific pattern that is consistent within the product and taught where it first appears, when no convention exists for the task.

## Further reading

- [Jakob's Law on Laws of UX](https://lawsofux.com/jakobs-law/): the law, its origin, and the research behind it.
- [Jakob's Law of Internet User Experience](https://www.nngroup.com/videos/jakobs-law-internet-ux/), Nielsen Norman Group
