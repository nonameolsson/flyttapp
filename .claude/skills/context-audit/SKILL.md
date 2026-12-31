---
name: context-audit
description: Audit a repository's agent-facing text, replace what code can enforce with types, lints and tests, and measure whether the rest earns its place in the context window. Only run when the user asks for it.
argument-hint: '[files or folders to audit]'
disable-model-invocation: true
---

Audit all unstructured agent-facing text in this repo (AGENTS.md, CLAUDE.md,
skills, cursor rules, architecture and spec docs) and replace as much of it as
possible with executable code, types, lints and tests. Then prove empirically
what text actually earns its context window.

Scope, if said: $ARGUMENTS. Otherwise everything above.

## 1. Inventory

List each file with its size in tokens (an estimate is fine) and when it is
loaded: every session, on demand, or only when someone opens it. Start with
what every session pays for.

Leave vendored files alone (see `.prettierignore` and lock files): report their
cost, but change them upstream.

## 2. Classify each claim

Split the text into single claims and give each one a verdict:

| Verdict | Meaning                                 | Action                        |
| ------- | --------------------------------------- | ----------------------------- |
| Enforce | A machine can check it                  | Write the check, cut the text |
| Derive  | The code, file tree or a script says it | Cut the text                  |
| Stale   | It is no longer true                    | Fix or cut, and report it     |
| Test    | Only an agent's behaviour can settle it | Measure it in step 4          |
| Keep    | A decision, a reason, or a safety rule  | Keep it, as short as possible |

Check claims against the code. Do not take the text's word for it.

The product spec and decision records say what people agreed. Code shows what
was built, not what was wanted: do not delete them, and ask before moving
anything out of them. Keep rules that guard production, secrets and personal
data even when no test can show their value.

## 3. Replace text with checks

Use the strongest form that fits: a type that makes the mistake impossible,
then a lint rule, then a test, then a script. Use the tools the repository
already has.

- Make the failure message say what to do. It replaces the text.
- Break the rule on purpose and see the check fail. Then cut the text.
- One rule per commit: the check and the deletion together.
- A comment next to the code beats a line in a file every session loads.

## 4. Measure what is left

Text earns its place when agents do measurably better with it.

1. Write tasks where the text should matter, drawn from real past changes. Each
   needs a pass or fail check that runs without judgement. Fix the checks
   before the first run.
2. Make two copies of the repository outside it, with and without the text
   under test, both without git history. The text must not survive elsewhere in
   the copy.
3. Run each task in a fresh `claude -p` process inside each copy, several times,
   with the same model and settings. A subagent of this session will not do: it
   can already have the text in its context.
4. Record pass rate, tokens and cost per arm. Check in the transcripts that
   each arm saw what it should.

Before the runs, tell the user how many there are and roughly what they cost,
and get a yes. Test groups of related text first, and split only the groups
that make a difference.

Cut text that changes nothing. A small sample shows only large effects: call a
result inconclusive when it is, and never call unmeasured text proven.

## 5. Report

- Tokens loaded per session, before and after.
- What became a check, what was cut, what was stale.
- The measurements: tasks, runs, pass rates, and what stays unproven.
