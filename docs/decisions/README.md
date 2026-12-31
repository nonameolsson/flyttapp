# Decisions

One file per decision about what Flyttapp does and why. They continue the
table in [section 13 of the spec](../SPEC.md#13-decisions), which holds the
decisions made up to 2026-12-23.

Each decision has its own file because a shared table made every open pull
request conflict with the next one merged.

## Adding one

Create `docs/decisions/<YYYY-MM-DD>-<short-name>.md`:

```markdown
# <The decision in one line>

Date: 2026-12-23. Status: 🟡 Default. Affects: §7.3, §8.

<What was decided and why, in a few sentences.>
```

- The status is one of the spec's markers: **✅ Decided** (agreed with the
  household) or **🟡 Default** (chosen so building can go on; may change).
- Update the spec's own text in the same pull request. The spec says how the
  app works now; the file here says why.
- When a later decision replaces one, add a new file and link to it from the
  old one.
- Do not keep a list of the files here: it would conflict just like the table.
- The repository is public: nothing personal about the household.
