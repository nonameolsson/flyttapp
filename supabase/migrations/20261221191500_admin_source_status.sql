-- Admin > Hämtning: how each listing source is doing, so an admin sees when
-- a source last worked and how long it has failed, not only its latest run.
-- Skipped runs (paused, or the source asked us to slow down) neither break
-- nor end a run of failures. Adds a function only; the running app is fine.
create function public.admin_source_status()
returns table (
	source text,
	last_run_at timestamptz,
	last_error text,
	last_ok_at timestamptz,
	failures_in_row integer,
	failing_since timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	return query
		with runs as (
			select r.source, r.started_at, r.errors
			from public.scrape_run r
			-- Runs logged as skipped before `skipped` existed have neither counts nor errors.
			where r.skipped is null and (r.errors is not null or r.found is not null)
		),
		latest as (
			select distinct on (r.source) r.source, r.started_at, r.errors
			from runs r
			order by r.source, r.started_at desc
		),
		last_ok as (
			select r.source, max(r.started_at) as ok_at
			from runs r
			where r.errors is null
			group by r.source
		),
		streak as (
			select r.source, count(*)::integer as failures, min(r.started_at) as since
			from runs r
			left join last_ok o on o.source = r.source
			where r.errors is not null and (o.ok_at is null or r.started_at > o.ok_at)
			group by r.source
		)
		select l.source, l.started_at, l.errors, o.ok_at,
			coalesce(s.failures, 0), s.since
		from latest l
		left join last_ok o on o.source = l.source
		left join streak s on s.source = l.source
		order by l.source;
end;
$$;

revoke all on function public.admin_source_status() from public, anon;
grant execute on function public.admin_source_status() to authenticated;
