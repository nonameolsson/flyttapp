<script lang="ts">
	import { resolve } from '$app/paths';
	import { isFetched } from '#lib/landlords.ts';
	import { latestBySource } from '#lib/admin.ts';
	import { adminActionLabel, adminActionTarget } from '#lib/admin-log.ts';
	import { latestByStage } from '#lib/job-runs.ts';
	import { stageLabel } from '#lib/stage-errors.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { apiQuotas, isoWeek } from '#lib/usage.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { ApiService, FetchedSourceName } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const locale = $derived(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');
	const formatTime = (iso: string) =>
		new Date(iso).toLocaleString(locale, {
			day: 'numeric',
			month: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Europe/Stockholm'
		});

	const landlordNames = $derived(new Map(data.landlords.map((l) => [l.id, l.name])));
	const source = (name: string) =>
		landlordNames.get(name) ??
		(name in sourceLabel ? sourceLabel[name as FetchedSourceName]() : name);

	type Route =
		| '/(app)/admin/fetch'
		| '/(app)/admin/alerts'
		| '/(app)/admin/households'
		| '/(app)/admin/landlords'
		| '/(app)/admin/health';

	const latestRuns = $derived(latestBySource(data.scrapeRuns));
	// The latest result of each stage after the fetch (issue #118).
	const stages = $derived(latestByStage(data.jobRuns));
	const lastFetch = $derived(data.scrapeRuns[0]?.started_at ?? null);
	const sum = (values: (number | null)[]) => values.reduce<number>((a, b) => a + (b ?? 0), 0);
	const members = $derived(sum(data.households.map((h) => h.members.length)));
	const listings = $derived(sum(data.households.map((h) => h.listings)));
	const withoutAreas = $derived(data.households.filter((h) => h.areas.length === 0).length);
	const appliedMigrations = $derived(data.migrations.filter((row) => row.applied).length);
	const envSet = $derived(data.env.filter((row) => row.state === 'set').length);
	// Usage and quotas (issue #123).
	const quotas = $derived(data.usage ? apiQuotas(data.usage.api, new Date()) : []);
	const quotaLabel: Record<ApiService, () => string> = {
		ors_matrix: m.admin_usage_ors_matrix,
		ors_geocode: m.admin_usage_ors_geocode
	};
	const activeJob = $derived(data.database?.cron_jobs.some((job) => job.active) ?? null);

	/** What needs someone to act, each with the section where it is done. */
	const attention: { text: string; route: Route; section: string; hash?: string }[] = $derived(
		[
			data.failingSources.length > 0 && {
				text: m.admin_attn_sources({ sources: data.failingSources.map(source).join(', ') }),
				route: '/(app)/admin/fetch' as const,
				section: m.admin_nav_fetch()
			},
			data.failingStages.length > 0 && {
				text: m.admin_attn_stages({
					stages: data.failingStages.map((stage) => stageLabel[stage]()).join(', ')
				}),
				route: '/(app)/admin/fetch' as const,
				// Straight to the stage's error and what to do about it.
				hash: '#admin-stages',
				section: m.admin_nav_fetch()
			},
			data.lastAlertRun?.errors && {
				text: m.admin_attn_alerts(),
				route: '/(app)/admin/alerts' as const,
				section: m.admin_nav_alerts()
			},
			withoutAreas > 0 && {
				text: m.admin_attn_no_areas({ count: withoutAreas }),
				route: '/(app)/admin/households' as const,
				section: m.admin_nav_households()
			},
			data.pendingSuggestions > 0 && {
				text: m.admin_landlords_pending({ count: data.pendingSuggestions }),
				route: '/(app)/admin/landlords' as const,
				section: m.admin_nav_landlords()
			},
			data.problems.env > 0 && {
				text: m.admin_env_problems({ count: data.problems.env }),
				route: '/(app)/admin/health' as const,
				section: m.admin_nav_health()
			},
			data.problems.migrations > 0 && {
				text: m.admin_migrations_missing({ count: data.problems.migrations }),
				route: '/(app)/admin/health' as const,
				section: m.admin_nav_health()
			},
			data.problems.cron && {
				text: m.admin_attn_cron(),
				route: '/(app)/admin/health' as const,
				section: m.admin_nav_health()
			},
			data.problems.http && {
				text: m.admin_attn_http(),
				route: '/(app)/admin/health' as const,
				section: m.admin_nav_health()
			}
		].filter((item) => !!item)
	);
</script>

<svelte:head>
	<title>{m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_overview()}</h1>
<p class="muted">{m.admin_intro()}</p>

{#if attention.length > 0}
	<section class="warning attention" aria-labelledby="admin-attention">
		<h2 id="admin-attention">{m.admin_attention_title()}</h2>
		<ul>
			{#each attention as item, i (i)}
				<li>
					<span>{item.text}</span>
					<a href="{resolve(item.route)}{item.hash ?? ''}">
						{m.admin_attention_open({ section: item.section })}
					</a>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<p class="all-good"><span class="stamp good">{m.admin_all_good()}</span></p>
{/if}

{#snippet fact(figure: string | number, label: string)}
	<span class="fact"><span class="figure">{figure}</span> {label}</span>
{/snippet}

<ul class="ledger" aria-label={m.admin_nav_label()}>
	<li>
		<a href={resolve('/(app)/admin/fetch')}>
			<h2>{m.admin_nav_fetch()}</h2>
			<span class="facts">
				{#if lastFetch}
					<span class="fact">
						{m.admin_fact_last()} <span class="figure">{formatTime(lastFetch)}</span>
					</span>
					{@render fact(latestRuns.length, m.admin_fact_sources())}
					{@render fact(sum(latestRuns.map((r) => r.found)), m.admin_fact_found())}
					{@render fact(sum(latestRuns.map((r) => r.new)), m.admin_fact_new())}
				{:else}
					<span class="muted">{m.admin_history_empty()}</span>
				{/if}
			</span>
		</a>
	</li>
	{#if stages.length > 0}
		<li>
			<a href="{resolve('/(app)/admin/fetch')}#admin-stages">
				<h2>{m.admin_stages_title()}</h2>
				<span class="facts">
					{#each stages as row (row.stage)}
						<span class="fact" title={row.errors ?? undefined}>
							{stageLabel[row.stage]()}
							{#if row.errors}
								<span class="stamp">{m.admin_stage_failed()}</span>
							{:else}
								<span class="figure">{formatTime(row.started_at)}</span>
							{/if}
						</span>
					{/each}
				</span>
			</a>
		</li>
	{/if}
	<li>
		<a href={resolve('/(app)/admin/alerts')}>
			<h2>{m.admin_nav_alerts()}</h2>
			<span class="facts">
				{#if data.lastAlertRun}
					<span class="fact">
						{m.admin_fact_last()}
						<span class="figure">{formatTime(data.lastAlertRun.started_at)}</span>
					</span>
					{@render fact(data.lastAlertRun.sent ?? '–', m.admin_fact_sent())}
					{@render fact(data.lastAlertRun.held ?? '–', m.admin_fact_held())}
				{:else}
					<span class="muted">{m.admin_alerts_empty()}</span>
				{/if}
			</span>
		</a>
	</li>
	<li>
		<a href={resolve('/(app)/admin/households')}>
			<h2>{m.admin_nav_households()}</h2>
			<span class="facts">
				{@render fact(data.households.length, m.admin_fact_households())}
				{@render fact(members, m.admin_fact_members())}
				{@render fact(listings, m.admin_fact_listings())}
			</span>
		</a>
	</li>
	<li>
		<a href={resolve('/(app)/admin/landlords')}>
			<h2>{m.admin_nav_landlords()}</h2>
			<span class="facts">
				{@render fact(data.landlords.length, m.admin_fact_landlords())}
				{@render fact(data.landlords.filter((l) => isFetched(l)).length, m.admin_fact_fetched())}
				{@render fact(data.pendingSuggestions, m.admin_fact_suggestions())}
			</span>
		</a>
	</li>
	<li>
		<a href={resolve('/(app)/admin/health')}>
			<h2>{m.admin_nav_health()}</h2>
			<span class="facts">
				{#if data.migrations.every((row) => row.applied !== null)}
					{@render fact(
						`${appliedMigrations}/${data.migrations.length}`,
						m.admin_fact_migrations()
					)}
				{/if}
				{@render fact(`${envSet}/${data.env.length}`, m.admin_fact_env())}
				{#if activeJob !== null}
					<span class="fact">
						{m.admin_fact_job()}
						{#if activeJob}
							<span class="stamp good">{m.admin_cron_active()}</span>
						{:else}
							<span class="stamp">{m.admin_cron_paused()}</span>
						{/if}
					</span>
				{/if}
			</span>
		</a>
	</li>
</ul>

<section class="usage" aria-labelledby="admin-usage">
	<h2 id="admin-usage">{m.admin_usage_title()}</h2>
	<ul class="ledger">
		{#if data.usage}
			<li>
				<div class="row">
					<h3>{m.admin_usage_activity()}</h3>
					<span class="facts">
						<span class="fact" title={m.admin_usage_active_hint()}>
							<span class="figure">{data.usage.active_7d}/{data.usage.households}</span>
							{m.admin_usage_active_7d()}
						</span>
						<span class="fact" title={m.admin_usage_active_hint()}>
							<span class="figure">{data.usage.active_30d}</span>
							{m.admin_usage_active_30d()}
						</span>
						{@render fact(`${data.usage.push_members}/${data.usage.members}`, m.admin_usage_push())}
						{@render fact(data.usage.push_subscriptions, m.admin_usage_devices())}
					</span>
				</div>
			</li>
			<li>
				<div class="row">
					<h3>{m.admin_usage_signups()}</h3>
					<span class="facts">
						{#each data.usage.signups as row (row.week)}
							<span class="fact" title={row.week}>
								{m.admin_usage_week({ week: isoWeek(row.week) })}
								<span class="figure">{row.count}</span>
							</span>
						{/each}
					</span>
				</div>
			</li>
		{/if}
		<li>
			<div class="row">
				<h3>{m.admin_usage_quotas()}</h3>
				<span class="facts">
					{#if data.aiCalls}
						<span class="fact" title={m.admin_usage_ai_peak({ count: data.aiCalls.peak })}>
							<span class="figure">{data.aiCalls.last.used}/{data.aiCalls.last.limit}</span>
							{m.admin_usage_ai_last()}
							{#if data.aiCalls.last.near}
								<span class="stamp">{m.admin_usage_near()}</span>
							{/if}
						</span>
					{:else}
						<span class="fact">{m.admin_usage_ai_none()}</span>
					{/if}
					{#each quotas as quota (quota.service)}
						<span class="fact" title={m.admin_usage_peak({ count: quota.peak })}>
							<span class="figure">{quota.today.used}/{quota.today.limit}</span>
							{quotaLabel[quota.service]()}
							{#if quota.today.near}
								<span class="stamp">{m.admin_usage_near()}</span>
							{/if}
						</span>
					{/each}
				</span>
			</div>
		</li>
	</ul>
</section>

<section class="log" aria-labelledby="admin-log">
	<h2 id="admin-log">{m.admin_log_title()}</h2>
	<p class="muted small">{m.admin_log_hint()}</p>
	{#if !data.actions}
		<p class="muted">{m.admin_log_failed()}</p>
	{:else if data.actions.length === 0}
		<p class="muted">{m.admin_log_empty()}</p>
	{:else}
		<ul class="ledger">
			{#each data.actions as row (row.id)}
				{@const target = adminActionTarget(row, source)}
				<li>
					<div class="entry">
						<p class="what">
							<strong>{adminActionLabel(row)}</strong>
							{#if target}<span class="target">{target}</span>{/if}
						</p>
						<p class="muted small">
							{row.admin_name ?? m.admin_log_unknown_admin()} ·
							<time class="figure" datetime={row.created_at}>{formatTime(row.created_at)}</time>
						</p>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.attention {
		margin-bottom: 1rem;
		padding: 0.75rem 1rem;
	}

	.attention h2 {
		margin: 0 0 0.35rem;
		color: var(--color-error);
	}

	.attention ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.attention li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.15rem 1rem;
		margin: 0;
		padding: 0.15rem 0;
		border-top: 1px dashed color-mix(in srgb, var(--color-error) 45%, transparent);
	}

	.attention li:first-child {
		border-top: none;
	}

	.attention a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.all-good {
		margin: 0 0 1.25rem;
	}

	/* One line per section: the whole row opens it */
	.ledger {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.ledger li {
		margin: 0;
	}

	.ledger li + li {
		border-top: 1px dashed var(--color-border);
	}

	.ledger a,
	.ledger .row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'name chevron' 'facts chevron';
		align-items: center;
		gap: 0.2rem 0.75rem;
		padding: 0.8rem 1rem;
		color: var(--color-text);
		text-decoration: none;
		transition: background-color 150ms ease-out;
	}

	.ledger a::after {
		content: '';
		grid-area: chevron;
		width: 0.75rem;
		height: 0.5rem;
		background: var(--chevron) center / contain no-repeat;
		transform: rotate(-90deg);
	}

	@media (hover: hover) {
		.ledger a:hover {
			background: color-mix(in srgb, var(--color-accent) 6%, transparent);
		}
	}

	.ledger a:focus-visible {
		outline-offset: -3px;
	}

	.ledger h2,
	.ledger h3 {
		grid-area: name;
		margin: 0;
		font-size: 1.2rem;
	}

	.facts {
		grid-area: facts;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.15rem 1rem;
		color: var(--color-muted);
		font-size: 0.95rem;
	}

	.fact .stamp {
		font-size: 0.75rem;
		margin-left: 0.25rem;
	}

	@media (min-width: 40rem) {
		.ledger a,
		.ledger .row {
			grid-template-columns: 9rem minmax(0, 1fr) auto;
			grid-template-areas: 'name facts chevron';
		}
	}

	.entry {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.1rem 1rem;
		padding: 0.6rem 1rem;
	}

	.entry p {
		margin: 0;
	}

	.what {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.5rem;
	}

	.target {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.usage,
	.log {
		margin-top: 1.75rem;
	}

	.usage > h2,
	.log > h2 {
		margin: 0 0 0.5rem;
	}

	@media (prefers-reduced-motion: reduce) {
		.ledger a {
			transition: none;
		}
	}
</style>
