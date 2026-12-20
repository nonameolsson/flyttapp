-- Every stage of the hourly run leaves a record (issue #118): travel times,
-- alerts, reminders, queue reminders, vacancy-page notices, notification
-- pruning and AI summaries. The fetch itself keeps its scrape_run rows. One
-- row per stage per run, grouped by run_id; counts only, never personal data,
-- like alert_run. Written by the fetch endpoint (secret key), read by admins.

create table public.job_run (
	id uuid primary key default gen_random_uuid(),
	-- The hourly run the stage belonged to.
	run_id uuid not null,
	stage text not null check (stage in (
		'places', 'alerts', 'reminders', 'queue_reminders', 'vacancy_pages',
		'prune_notifications', 'summaries'
	)),
	started_at timestamptz not null,
	finished_at timestamptz not null,
	-- What the stage did, e.g. {"sent": 2, "held": 0}; numbers only.
	counts jsonb not null default '{}'::jsonb check (jsonb_typeof(counts) = 'object'),
	-- Set when the stage, or a part of it, failed.
	errors text check (errors is null or char_length(errors) <= 2000)
);

comment on table public.job_run is
	'One stage of an hourly run (issue #118), for the admin page. Holds counts only.';

create index job_run_started_idx on public.job_run (started_at desc);

alter table public.job_run enable row level security;

revoke all on public.job_run from anon, authenticated;
grant select on public.job_run to authenticated;
grant select, insert, delete on public.job_run to service_role;

create policy "Admins can read job runs"
	on public.job_run for select to authenticated
	using ((select private.is_admin()));
