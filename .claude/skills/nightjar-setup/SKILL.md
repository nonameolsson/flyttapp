---
name: nightjar-setup
description: First use of Nightjar in this repo, ending at a draft pull request. Use when the person wants to set Nightjar up, try it for the first time, or asks how to get started.
---

# First use of Nightjar

Walk the person from nothing to a draft pull request Nightjar built, by driving the `nightjar` CLI. The CLI holds every guess, check and default; you relay what it says and run the next command. Setup logic written here drifts from it.

**The person gives the Go, never you.** The Go is the Signal on a Feature (the label `factory-go` by default, a tag on Azure DevOps) that starts a build, and Nightjar builds a Feature only when it is assigned to the person and carries it. Do not assign the Feature, add the Go, or touch the Tracker by hand at any step.

Work from the repo's root. Say what each command is about to do before you run it, and quote the CLI's own words when you pass on a result.

## 1. Find `nightjar`

Pick the runner: use `nightjar` when `command -v nightjar` finds it, else `npx --no-install nightjar` when `npx --no-install nightjar --version` prints a version. Use that runner for every command in this skill: where a command below says `nightjar`, run `npx --no-install nightjar` in its place. A repo that already has `@nonameolsson/nightjar` as a dev dependency needs no global install, and `npx --no-install` never downloads the unrelated npm package named `nightjar`.

When neither works, tell the person `nightjar` is not installed (it needs Node 24) and ask to run `npm i -g @nonameolsson/nightjar`. Run it on their yes, then `command -v nightjar` again. When the install is refused or fails, give the person that command for a terminal, and wait for them to say it is done.

Done when `command -v nightjar` prints a path or `npx --no-install nightjar --version` prints a version.

## 2. Check the machine

Run `nightjar init --dry-run`. It checks the machine first (platform, sandbox tools, Node, `claude` signed in, the Tracker and Code host logins, `git` and an `origin`), lists every failure with the command that fixes it, and exits 2. It writes and creates nothing.

For each failure, take the person through its fix one at a time, in their words: say what is wrong, run the fix when it is a command you may run and they agree, and give it to them for a terminal when it needs `sudo`, a browser login (`gh auth login`, `az login`, `claude`) or their own secrets. Then run `nightjar init --dry-run` again.

When `ANTHROPIC_API_KEY` is set, the CLI refuses unless `--use-api-key` is passed, which bills that key instead of the person's Claude plan. Put that choice to the person with both costs named, and pass `--use-api-key` on every `nightjar` command from here on only if they choose it.

Done when `nightjar init --dry-run` exits 0.

## 3. Settle the setup

`init --dry-run` ends with the summary: the Tracker and Code host it guessed from `origin`, the check command, the commands the Coding agent may run, the files it would write and the Signal labels it would create. Show it to the person and ask what to change.

A value it could not guess shows as `<missing>` with the flag to pass (a check command, or on Azure DevOps the two work item types). Ask the person for each. Each answer has a flag: `--check`, `--setup` (the install a fresh worktree needs; `none` for no setup), `--allowed-commands` (comma separated, or `none`), `--tracker` and `--code-host` (the type), and a field of either as `--tracker-` or `--code-host-` then `repo`, `organization`, `project`, `path`, and on the Tracker `feature-type` and `ticket-type`. Run `nightjar init --dry-run` again with the flags until it shows no `<missing>` and the person has nothing to change.

Detect the install command yourself: `npm ci` for `package-lock.json`, `pnpm install --frozen-lockfile` for `pnpm-lock.yaml`, `yarn install --frozen-lockfile` for `yarn.lock`, `bun install --frozen-lockfile` for `bun.lock`. A fresh Session worktree has no packages, so without `--setup` the first check fails. Installs belong in `setup`, never in `--allowed-commands`. Show the person the `setup:` line of the dry run and pass `--setup` when you chose a command the CLI did not guess.

Then run `nightjar init --yes` with the same flags. It writes `factory.json`, creates the Signal labels, runs the check once and prints a recap. A `factory.json` already in the repo is kept, and the rest runs as before.

- **Keep the recap.** Hold its text, unedited, for step 7.
- **A failing check command** stops every Ticket. `init` prints the last 30 lines of the check's output: read them, and when they show missing packages, the fix is `--setup`. Tell the person, and do not go on to step 4 until they have fixed the check or chosen another with `--check`.
- **`.gitignore`.** `init --yes` leaves it alone and says to add `.factory/`. Offer to append that line, and do it on their yes.
- **Commits.** Neither `init` nor you commits anything. The person commits `factory.json` and `.gitignore`.

Done when `nightjar init --yes` exits 0 and you hold its recap.

## 4. Draft the first Feature

The first Feature is one Feature with one Ticket, small enough to build in minutes. Suggest "Add a short 'Built with Nightjar' note to the README", or "Create a README with one line about this repo" when the repo has no README, and let the person take it or give their own.

Read the `feature` skill (`/nightjar:feature`, or `nightjar-feature` where `nightjar init --skills` copied it) and use its file shape (its step 4), its dry run (step 5) and its make (step 6). Here the Feature holds exactly one Ticket. Its acceptance criteria are the person's sentence and "the check passes". Leave out `**Model:**` and `**Effort:**`. Write it to `.factory/plans/first.md`.

Show the person the Feature and its Ticket. On their yes, run `nightjar create .factory/plans/first.md`. It makes the Feature with no Signal and the Ticket ready, and prints each reference.

Done when `nightjar create` exits 0 and you have the Feature's reference.

## 5. The Go

Give the person the Feature's link, built from the reference `create` printed. Ask them to do two things on the Tracker themselves: assign the Feature to themselves, and add the Go. Say that the Go belongs on the Feature, not on its Ticket. Then wait for them to say they have.

When they say so, run `nightjar doctor FEATURE` with the Feature's reference. It checks the Feature's Tickets against the Ticket contract, prints `ok` or each fault, and exits 1 when one fails. Run plain `nightjar doctor` too: it lists the Features a run would build, and this one appearing there shows it is assigned to the person and carries the Go.

When the Feature is missing from that list, say which of the two it lacks (the assignment, or the Go on the Feature itself) and wait again.

Done when `doctor FEATURE` exits 0 and `nightjar doctor` lists the Feature.

## 6. Build

Tell the person the build takes a few minutes, bills their Claude plan (or the API key, with `--use-api-key`), and works in a worktree of its own outside their checkout.

Run `nightjar --once` as a background command, and read its output until it exits. It builds the oldest Feature assigned to the person that carries the Go. When they have another such Feature, run `nightjar build FEATURE` with this one's reference instead. Report the draft pull request's link from its output.

When it hands a Ticket back (the check stayed red, or the Ticket needs info), give the person the Next step Nightjar posted on the Feature or Ticket, word for word, and how to give the Go again. Do not run it again yourself.

### Whether the build runs from inside Claude Code

Not yet confirmed by a run: no one has tried `nightjar --once` from inside a Claude Code session. The code says to expect a failure where the Bash tool's sandbox is on. Every Session runs `claude` with its own sandbox, and a sandbox does not start inside another. `nightjar` itself needs the network (Tracker, Code host, `git push`, Claude), the `~/.nightjar/worktrees` folder and the `~/.claude` login, which that sandbox blocks by default.

Run it the ordinary way and leave the sandbox settings as the person has them: they are the person's to change. When the Bash tool refuses the command, or the run stops on a sandbox, network or permission error before a Session starts, say so and give the person this for a terminal in the repo:

```
nightjar --once
```

Tell the person the Feature is ready and nothing is lost: they can run that any time, and `nightjar --watch` there builds each Feature as it gets the Go. When the run does build here, report its pull request as above.

Done when you have reported the draft pull request's link, or the person holds the terminal command.

## 7. The recap

Print the recap `nightjar init --yes` gave you in step 3, word for word, as the last thing you say. Put a line above it with the draft pull request's link when step 6 produced one, and add nothing below it.
