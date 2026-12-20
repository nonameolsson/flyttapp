#!/usr/bin/env bash
# Prints app=true or app=false: whether anything the deployed app is built
# from changed since the given commit. Docs, tests, scripts, migrations and
# workflow files alone do not need a deploy. An unknown base counts as a change.
set -euo pipefail
base="${1:-}"
if [ -n "$base" ] && git cat-file -e "$base^{commit}" 2>/dev/null &&
	git diff --quiet "$base" HEAD -- . \
		':!docs' ':!*.md' ':!.claude' ':!.impeccable' ':!supabase' \
		':!scripts' ':!.github' ':!**/*.spec.ts'; then
	echo "app=false"
else
	echo "app=true"
fi
