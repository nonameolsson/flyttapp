---
name: elegant-redo
description: Throw away a fix that works but is mediocre and build the elegant solution instead, using what the first attempt taught. Only run when the user asks for it.
argument-hint: '[what to redo, or what bothers you about it]'
disable-model-invocation: true
---

Knowing everything you know now, scrap this and implement the elegant solution.

What to redo, if said: $ARGUMENTS. Otherwise it is the latest fix in this
conversation; on a fresh session, the current branch's diff against `main`. If
neither holds a change, ask what to redo.

## 1. Write down what the first attempt taught

Before touching code, in a few lines:

- The real cause or need, which may differ from what was first asked.
- What the fix had to work around, and why.
- The cases it has to handle, including any found by a failing test or a
  review.

## 2. Design again from scratch

Design as if the first attempt did not exist. Look for:

- The layer where the problem starts, not where it showed.
- Something the codebase already has that does this.
- A shape where the special cases cannot happen, instead of being handled.
- Less code: fewer branches, flags and new names.

Say the new design in a few sentences and how it differs. A bigger diff is fine
when it removes the cause; a rewrite of unrelated code is not.

If the first fix already is the simplest honest solution, say so and stop.
Don't rewrite for the sake of it.

## 3. Replace, don't patch

- Keep the old attempt recoverable: commit it, or save its diff outside the
  repository.
- Take out only what the first attempt changed. Leave other uncommitted work
  and other people's commits alone. Don't rewrite pushed history; a new commit
  that replaces the code is enough.
- Keep the tests that describe the wanted behaviour. Remove only those that
  test the old code's insides.
- Build the new design. No leftovers: helpers, comments and docs that only the
  old fix needed go too.

## 4. Prove it

Run the project's checks and the case that started this. Then report what got
simpler, what behaviour changed, and what is not verified. If the new version
turns out no better than the old, say that and go back to the old one.
