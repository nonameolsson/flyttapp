#!/usr/bin/env bash
# Checks the migration versions in supabase/migrations:
#   * every file is named <14-digit version>_<name>.sql;
#   * no two files share a version (db push records each version once, so
#     the second one fails on staging and blocks every migration after it);
#   * with a base commit, every migration added since it is newer than every
#     migration in the base (db push refuses one older than the applied ones).
# A renamed migration is not "added": renaming one that no environment has
# applied yet is how a clash is repaired. Usage: migration-versions.sh [base]
set -euo pipefail
dir=supabase/migrations
base="${1:-}"
status=0

versions=$(
	for file in "$dir"/*.sql; do
		name=$(basename "$file")
		if [[ ! "$name" =~ ^[0-9]{14}_[a-z0-9_]+\.sql$ ]]; then
			echo "::error file=$file::Migration file names are <14-digit version>_<name>.sql: $name" >&2
			status=1
		fi
		echo "${name%%_*}"
	done
)
duplicates=$(echo "$versions" | sort | uniq -d)
for version in $duplicates; do
	echo "::error::Migration version $version is used by more than one file:" \
		"$(cd "$dir" && ls "$version"_*.sql | tr '\n' ' ')" >&2
	status=1
done

if [ -n "$base" ]; then
	newest=$(git ls-tree --name-only "$base" "$dir/" | sed -n 's#.*/\([0-9]\{14\}\)_.*#\1#p' | sort | tail -1)
	added=$(git diff --name-only --no-renames --diff-filter=A "$base" HEAD -- "$dir" || true)
	# --no-renames would list a rename as added: leave out files the base had under another name.
	renamed=$(git diff --name-only -M --diff-filter=R "$base" HEAD -- "$dir" || true)
	for file in $added; do
		if echo "$renamed" | grep -qx "$file"; then continue; fi
		version=$(basename "$file" | cut -d_ -f1)
		if [ -n "$newest" ] && [[ ! "$version" > "$newest" ]]; then
			echo "::error file=$file::Migration $version is not newer than $newest, the newest on the base branch. Use a later version." >&2
			status=1
		fi
	done
fi

if [ "$status" -eq 0 ]; then echo "Migration versions are unique and in order."; fi
exit "$status"
