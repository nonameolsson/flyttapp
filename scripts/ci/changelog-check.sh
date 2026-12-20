#!/usr/bin/env bash
# Fails a pull request that changes the app (src/ or messages/, tests aside)
# without changing CHANGELOG.md, unless its body has a line
# `Changelog: none, <why>`. See docs/agents/changelog.md.
# Usage: changelog-check.sh <base sha> <head sha>, with PR_BODY in the environment.
set -euo pipefail
base="$1"
head="$2"
# What the branch changed since it left the base, not what main gained since.
changed=$(git diff --name-only "$base...$head")
app=$(grep -E '^(src|messages)/' <<<"$changed" | grep -vE '\.spec\.ts$' || true)
if [ -z "$app" ]; then
	echo "No app change: no changelog entry needed."
	exit 0
fi
if grep -qx 'CHANGELOG.md' <<<"$changed"; then
	echo "CHANGELOG.md changed."
	exit 0
fi
if grep -qiE '^\s*Changelog:\s*none\s*,\s*\S' <<<"${PR_BODY:-}"; then
	echo "The body says no entry is due: $(grep -iE '^\s*Changelog:\s*none' <<<"$PR_BODY" | head -1)"
	exit 0
fi
echo "::error::This pull request changes the app but not CHANGELOG.md. Add an entry (docs/agents/changelog.md), or a line 'Changelog: none, <why>' to the pull request's body."
exit 1
