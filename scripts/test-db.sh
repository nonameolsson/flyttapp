#!/usr/bin/env bash
# Applies the Supabase migrations to a throwaway local Postgres and runs the
# SQL tests in supabase/sql-tests. Needs PostgreSQL 15+ binaries (initdb,
# pg_ctl, psql); no Docker or Supabase CLI required.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
bindir="${PG_BINDIR:-$(pg_config --bindir 2>/dev/null || true)}"
if [[ -z "$bindir" || ! -x "$bindir/initdb" ]]; then
	bindir="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1)"
fi
if [[ ! -x "$bindir/initdb" ]]; then
	echo "Could not find initdb. Install PostgreSQL or set PG_BINDIR." >&2
	exit 1
fi

tmp="$(mktemp -d)"
port="${PG_TEST_PORT:-54399}"
cleanup() {
	"$bindir/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true
	rm -rf "$tmp"
}
trap cleanup EXIT

# initdb refuses to run as root, so use the postgres user in that case.
run() {
	if [[ "$(id -u)" == "0" ]]; then
		chown -R postgres "$tmp"
		su postgres -s /bin/bash -c "$(printf '%q ' "$@")"
	else
		"$@"
	fi
}

run "$bindir/initdb" -D "$tmp/data" -U postgres --auth=trust >/dev/null
run "$bindir/pg_ctl" -D "$tmp/data" -o "-p $port -k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null

psql_run() {
	"$bindir/psql" -h "$tmp" -p "$port" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"
}

psql_run -f "$root/supabase/sql-tests/00_supabase_stub.sql" >/dev/null
for migration in "$root"/supabase/migrations/*.sql; do
	echo "Applying $(basename "$migration")"
	psql_run -f "$migration" >/dev/null
done
for test in "$root"/supabase/sql-tests/[1-9]*.sql; do
	echo "Running $(basename "$test")"
	psql_run -f "$test" >/dev/null
done
echo "All database tests passed."
