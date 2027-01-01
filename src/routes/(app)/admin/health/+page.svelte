<script lang="ts">
	import { scrollable } from '#lib/scrollable.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { adminTime } from '#lib/admin-dates.ts';
	import type { EnvFeature } from '#lib/admin.ts';
	import RunError from '../RunError.svelte';
	import type { PageProps } from './$types';

	// Everything here comes from the admin layout's checks.
	let { data }: PageProps = $props();

	// What an optional variable turns on (issue #119).
	const envFeature: Record<EnvFeature, () => string> = {
		push: m.admin_env_feature_push,
		adapter_issues: m.admin_env_feature_adapter_issues,
		travel_times: m.admin_env_feature_travel_times,
		transit: m.admin_env_feature_transit,
		ai: m.admin_env_feature_ai,
		voice: m.admin_env_feature_voice
	};

	/** "7 * * * *" in words; anything but an hourly job as it is written. */
	function schedule(cron: string): string {
		const minute = /^(\d{1,2}) \* \* \* \*$/.exec(cron)?.[1];
		return minute ? m.admin_cron_hourly({ minute }) : cron;
	}

	const missingMigrations = $derived(data.migrations.filter((row) => row.applied === false));
	const migrationsUnknown = $derived(data.migrations.some((row) => row.applied === null));
</script>

<svelte:head>
	<title>{m.admin_nav_health()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_health()}</h1>

<section class="card" aria-labelledby="admin-env">
	<h2 id="admin-env">{m.admin_env_title()}</h2>
	{#if data.problems.env > 0}
		<p class="warning" role="alert">{m.admin_env_problems({ count: data.problems.env })}</p>
	{/if}
	<ul class="checks">
		{#each data.env as row (row.name)}
			<li>
				<code>{row.name}</code>
				{#if row.state === 'set'}
					<span class="stamp good">{m.admin_env_set()}</span>
				{:else if row.state === 'too_short'}
					<span class="stamp">{m.admin_env_too_short()}</span>
				{:else if row.required}
					<span class="stamp">{m.admin_env_missing()}</span>
				{:else}
					<span class="badge muted">{m.admin_env_off()}</span>
				{/if}
				{#if row.feature}
					<span class="muted small">
						{row.state === 'set'
							? envFeature[row.feature]()
							: m.admin_env_feature_off({ feature: envFeature[row.feature]() })}
					</span>
				{/if}
			</li>
		{/each}
	</ul>
	<p class="muted small">{m.admin_env_hint()}</p>
</section>

<section class="card" aria-labelledby="admin-migrations">
	<h2 id="admin-migrations">{m.admin_migrations_title()}</h2>
	{#if migrationsUnknown}
		<p class="muted">{m.admin_migrations_unknown()}</p>
	{:else if missingMigrations.length > 0}
		<p class="warning" role="alert">
			{m.admin_migrations_missing({ count: missingMigrations.length })}
		</p>
		<ul class="checks">
			{#each missingMigrations as row (row.version)}
				<li>
					<code>{row.file}</code>
					<span class="stamp">{m.admin_not_applied()}</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="success">{m.admin_migrations_ok({ count: data.migrations.length })}</p>
	{/if}
	{#if !migrationsUnknown}
		<details>
			<summary>{m.admin_migrations_all({ count: data.migrations.length })}</summary>
			<ul class="checks">
				{#each data.migrations as row (row.version)}
					<li>
						<code>{row.file}</code>
						{#if row.applied}
							<span class="stamp good">{m.admin_applied()}</span>
						{:else}
							<span class="stamp">{m.admin_not_applied()}</span>
						{/if}
					</li>
				{/each}
			</ul>
		</details>
	{/if}
</section>

<section class="card" aria-labelledby="admin-cron">
	<h2 id="admin-cron">{m.admin_cron_title()}</h2>
	{#if data.problems.http}
		<p class="warning" role="alert">{m.admin_attn_http()}</p>
	{/if}
	{#if !data.database}
		<p class="muted">{m.admin_unread_database()}</p>
	{:else if data.database.cron_jobs.length === 0}
		<p class="muted">{m.admin_cron_none()}</p>
	{:else}
		<ul class="checks">
			{#each data.database.cron_jobs as job (job.id)}
				<li>
					<code>{job.name ?? job.id}</code>
					<span class="muted">{schedule(job.schedule)}</span>
					{#if job.active}
						<span class="stamp good">{m.admin_cron_active()}</span>
					{:else}
						<span class="stamp">{m.admin_cron_paused()}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if data.database && data.database.http_responses.length > 0}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<caption>{m.admin_http_title()}</caption>
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_col_status()}</th>
						<th scope="col">{m.admin_col_result()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.database.http_responses as response, i (i)}
						<tr>
							<td class="nowrap">{adminTime(response.created)}</td>
							<td class="figure">{response.status_code ?? '–'}</td>
							<td>
								{#if response.timed_out}
									<span class="error">{m.admin_timed_out()}</span>
								{:else if response.error}
									<span class="error">{response.error}</span>
								{:else if response.status_code && response.status_code < 300}
									<span class="success">{m.admin_ok()}</span>
								{:else}
									<span class="error">{m.admin_http_failed()}</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
	{#if data.database && data.database.cron_runs.length > 0}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<caption>{m.admin_cron_runs_title()}</caption>
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_col_result()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.database.cron_runs as run, i (i)}
						<tr>
							<td class="nowrap">{adminTime(run.start_time)}</td>
							<td>
								{#if run.status === 'succeeded'}
									<span class="success">{m.admin_ok()}</span>
								{:else if run.status === 'failed'}
									<RunError title={m.admin_http_failed()} raw={run.message ?? '–'} />
								{:else}
									<span class="muted">{m.admin_cron_running()}</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	/* What a variable is for, on a line of its own under its name and state. */
	.checks li > .small {
		flex-basis: 100%;
	}

	details {
		margin-top: 0.5rem;
	}
</style>
