<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { adminTime } from '#lib/admin-dates.ts';
	import { isFetched } from '#lib/landlords.ts';
	import { latestBySource } from '#lib/admin.ts';
	import { latestByStage } from '#lib/job-runs.ts';
	import { stageLabel } from '#lib/stage-errors.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import type { AdminPart, AttentionItem, AttentionKind } from '#lib/admin-attention.ts';
	import { isoWeek } from '#lib/usage.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { ApiService, FetchedSourceName } from '#lib/supabase/database.types.ts';
	import ActionLog from './ActionLog.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const landlordNames = $derived(new Map((data.landlords ?? []).map((l) => [l.id, l.name])));
	const source = (name: string) =>
		landlordNames.get(name) ??
		(name in sourceLabel ? sourceLabel[name as FetchedSourceName]() : name);

	const latestRuns = $derived(latestBySource(data.scrapeRuns));
	// The latest result of each stage after the fetch (issue #118).
	const stages = $derived(latestByStage(data.jobRuns));
	const failedStages = $derived(stages.filter((row) => row.errors));
	const lastFetch = $derived(data.scrapeRuns[0]?.started_at ?? null);
	const households = $derived(data.overview.households);
	const withoutAreas = $derived(data.overview.withoutAreas);
	const lastAlertRun = $derived(data.overview.lastAlertRun);
	const usage = $derived(data.overview.usage);
	const sum = (values: (number | null)[]) => values.reduce<number>((a, b) => a + (b ?? 0), 0);
	const appliedMigrations = $derived(data.migrations.filter((row) => row.applied).length);
	const requiredEnv = $derived(data.env.filter((row) => row.required));
	const isSet = (row: { state: string }) => row.state === 'set';
	const optionalOff = $derived(data.env.filter((row) => !row.required && !isSet(row)).length);
	const aiOn = $derived(
		!!data.ai?.enabled && data.env.some((row) => row.name === 'ANTHROPIC_API_KEY' && isSet(row))
	);
	const quotaLabel: Record<ApiService, () => string> = {
		ors_matrix: m.admin_usage_ors_matrix,
		ors_geocode: m.admin_usage_ors_geocode,
		resrobot_trip: m.admin_usage_resrobot_trip
	};
	const activeJob = $derived(data.database?.cron_jobs.some((job) => job.active) ?? null);

	const partLabel: Record<AdminPart, () => string> = {
		fetch: m.admin_nav_fetch,
		stages: m.admin_stages_title,
		alerts: m.admin_nav_alerts,
		ai: m.admin_nav_ai,
		households: m.admin_nav_households,
		landlords: m.admin_nav_landlords,
		admins: m.admin_nav_admins,
		health: m.admin_nav_health,
		usage: m.admin_usage_title
	};
	const unread = $derived([...new Set([...data.unread, ...data.unreadHere])]);
	const isUnread = (part: AdminPart) => unread.includes(part);

	/** What each kind says, and the part of the admin pages its link names. */
	const attentionText: Record<AttentionKind, (count: number) => string> = {
		cron: () => m.admin_attn_cron(),
		http: () => m.admin_attn_http(),
		stale: () => m.admin_attn_stale({ time: data.lastRunAt ? adminTime(data.lastRunAt) : '–' }),
		sources: () => m.admin_attn_sources({ sources: data.failingSources.map(source).join(', ') }),
		stages: () =>
			m.admin_attn_stages({
				stages: data.failingStages.map((stage) => stageLabel[stage]()).join(', ')
			}),
		alerts: () => m.admin_attn_alerts(),
		env: (count) => m.admin_env_problems({ count }),
		migrations: (count) => m.admin_migrations_missing({ count }),
		quota: () =>
			m.admin_attn_quota({
				quotas: data.overview.quotas
					.filter((quota) => quota.use.near)
					.map(({ use, service }) => `${use.used}/${use.limit} ${quotaLabel[service]()}`)
					.join(', ')
			}),
		suggestions: (count) => m.admin_landlords_pending({ count }),
		no_areas: () => {
			const names = withoutAreas.slice(0, 3).map((h) => h.name);
			const more = withoutAreas.length - names.length;
			return m.admin_attn_no_areas({
				households: names.join(', ') + (more > 0 ? ` +${more}` : '')
			});
		}
	};
	const attentionPart: Record<AttentionKind, AdminPart> = {
		cron: 'health',
		http: 'health',
		stale: 'health',
		sources: 'fetch',
		stages: 'stages',
		alerts: 'alerts',
		env: 'health',
		migrations: 'health',
		quota: 'usage',
		suggestions: 'landlords',
		no_areas: 'households'
	};
	type LedgerPart = Exclude<AdminPart, 'usage'> | 'listings';
	const LEDGER: LedgerPart[] = [
		'fetch',
		'stages',
		'alerts',
		'ai',
		'listings',
		'households',
		'landlords',
		'admins',
		'health'
	];
	const rowOf = $derived<Record<LedgerPart, Snippet>>({
		fetch: fetchRow,
		stages: stagesRow,
		alerts: alertsRow,
		ai: aiRow,
		listings: listingsRow,
		households: householdsRow,
		landlords: landlordsRow,
		admins: adminsRow,
		health: healthRow
	});
	/**
	 * The last fetch always shows, as a sign that things run; another section
	 * only when something is up with it. The rest is folded: the menu has them.
	 */
	const needing = $derived(new Set(data.attention.map((item) => attentionPart[item.kind])));
	const isShown = (part: LedgerPart) =>
		part === 'fetch' ||
		(part === 'listings' ? isUnread('households') : needing.has(part) || isUnread(part));
	const shownRows = $derived(LEDGER.filter(isShown));
	const quietRows = $derived(LEDGER.filter((part) => !isShown(part)));

	const megabytes = (bytes: number) =>
		`${new Intl.NumberFormat(getLocale()).format(Math.round(bytes / 1_000_000))} MB`;
	const problems = $derived(data.attention.filter((item) => item.level === 'problem'));
	const todos = $derived(data.attention.filter((item) => item.level === 'todo'));
</script>

<svelte:head>
	<title>{m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_overview()}</h1>
<p class="muted">{m.admin_intro()}</p>

{#snippet slip(items: AttentionItem[])}
	{#each items as item (item.kind)}
		<li>
			<span>{attentionText[item.kind](item.count)}</span>
			<a
				href="{resolve(item.route)}{item.kind === 'no_areas'
					? `#household-${withoutAreas[0]?.id}`
					: item.hash}"
			>
				{m.admin_attention_open({ section: partLabel[attentionPart[item.kind]]() })}
			</a>
		</li>
	{/each}
{/snippet}

{#if problems.length > 0 || unread.length > 0}
	<section class="warning attention" aria-labelledby="admin-attention">
		<h2 id="admin-attention">{m.admin_attention_title()}</h2>
		<ul>
			{#if unread.length > 0}
				<li>
					<span>
						{m.admin_attn_unread({ parts: unread.map((part) => partLabel[part]()).join(', ') })}
					</span>
				</li>
			{/if}
			{@render slip(problems)}
		</ul>
	</section>
{:else}
	<p class="all-good"><span class="stamp good">{m.admin_all_good()}</span></p>
{/if}

{#if todos.length > 0}
	<section class="attention todo" aria-labelledby="admin-todo">
		<h2 id="admin-todo">{m.admin_todo_title()}</h2>
		<ul>
			{@render slip(todos)}
		</ul>
	</section>
{/if}

{#snippet fact(figure: string | number, label: string)}
	<span class="fact"><span class="figure">{figure}</span> {label}</span>
{/snippet}

{#snippet notRead()}
	<span class="muted">{m.admin_unread_fact()}</span>
{/snippet}

{#snippet fetchRow()}
	<li>
		<a href={resolve('/(app)/admin/fetch')}>
			<h2>{m.admin_nav_fetch()}</h2>
			<span class="facts">
				{#if lastFetch}
					<span class="fact">
						{m.admin_fact_last()} <span class="figure">{adminTime(lastFetch)}</span>
					</span>
					{@render fact(latestRuns.length, m.admin_fact_sources())}
					{@render fact(sum(latestRuns.map((r) => r.found)), m.admin_fact_found())}
					{@render fact(sum(latestRuns.map((r) => r.new)), m.admin_fact_new())}
				{:else if isUnread('fetch')}
					{@render notRead()}
				{:else}
					<span class="muted">{m.admin_history_empty()}</span>
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet stagesRow()}
	<li>
		<a href="{resolve('/(app)/admin/fetch')}#admin-stages">
			<h2>{m.admin_stages_title()}</h2>
			<span class="facts">
				{#if stages.length > 0}
					<span class="fact">
						{m.admin_fact_last()}
						<span class="figure">{adminTime(data.jobRuns[0].started_at)}</span>
					</span>
					<span class="fact">
						{m.admin_fact_stages_done({
							done: stages.length - failedStages.length,
							total: stages.length
						})}
					</span>
					{#each failedStages as row (row.stage)}
						<span class="fact">
							{stageLabel[row.stage]()}
							<span class="figure">{adminTime(row.started_at)}</span>
							<span class="stamp">{m.admin_stage_failed()}</span>
						</span>
					{/each}
				{:else if isUnread('stages')}
					{@render notRead()}
				{:else}
					<span class="muted">{m.admin_stages_empty()}</span>
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet alertsRow()}
	<li>
		<a href={resolve('/(app)/admin/alerts')}>
			<h2>{m.admin_nav_alerts()}</h2>
			<span class="facts">
				{#if lastAlertRun}
					<span class="fact">
						{m.admin_fact_last()} <span class="figure">{adminTime(lastAlertRun.started_at)}</span>
					</span>
					{@render fact(lastAlertRun.sent ?? '–', m.admin_fact_sent())}
					{@render fact(lastAlertRun.held ?? '–', m.admin_fact_held())}
				{:else if isUnread('alerts')}
					{@render notRead()}
				{:else}
					<span class="muted">{m.admin_alerts_empty()}</span>
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet aiRow()}
	<li>
		<a href={resolve('/(app)/admin/ai')}>
			<h2>{m.admin_nav_ai()}</h2>
			<span class="facts">
				{#if data.ai}
					{#if aiOn}
						<span class="stamp good">{m.admin_ai_on()}</span>
					{:else}
						<span class="badge muted">{m.admin_ai_off()}</span>
					{/if}
					{@render fact(data.ai.pending, m.admin_fact_ai_pending())}
				{:else}
					{@render notRead()}
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet listingsRow()}
	<li>
		<a href={resolve('/(app)/admin/listings')}>
			<h2>{m.admin_nav_listings()}</h2>
			<span class="facts">
				{#if households}
					{@render fact(sum(households.map((h) => h.listings)), m.admin_fact_listings())}
				{:else}
					{@render notRead()}
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet householdsRow()}
	<li>
		<a href={resolve('/(app)/admin/households')}>
			<h2>{m.admin_nav_households()}</h2>
			<span class="facts">
				{#if households}
					{@render fact(households.length, m.admin_fact_households())}
					{@render fact(sum(households.map((h) => h.members.length)), m.admin_fact_members())}
				{:else}
					{@render notRead()}
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet landlordsRow()}
	<li>
		<a href={resolve('/(app)/admin/landlords')}>
			<h2>{m.admin_nav_landlords()}</h2>
			<span class="facts">
				{#if data.landlords}
					{@render fact(data.landlords.length, m.admin_fact_landlords())}
					{@render fact(data.landlords.filter((l) => isFetched(l)).length, m.admin_fact_fetched())}
				{/if}
				{#if data.pendingSuggestions !== null}
					{@render fact(data.pendingSuggestions, m.admin_fact_suggestions())}
				{/if}
				{#if isUnread('landlords')}
					{@render notRead()}
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet adminsRow()}
	<li>
		<a href={resolve('/(app)/admin/admins')}>
			<h2>{m.admin_nav_admins()}</h2>
			<span class="facts">
				{#if data.adminCount !== null}
					{@render fact(data.adminCount, m.admin_fact_admins())}
				{:else}
					{@render notRead()}
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet healthRow()}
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
				{@render fact(
					`${requiredEnv.filter(isSet).length}/${requiredEnv.length}`,
					m.admin_fact_env()
				)}
				{#if optionalOff > 0}
					{@render fact(optionalOff, m.admin_fact_env_off())}
				{/if}
				{#if activeJob !== null}
					<span class="fact">
						{m.admin_fact_job()}
						{#if activeJob}
							<span class="stamp good">{m.admin_cron_active()}</span>
						{:else}
							<span class="stamp">{m.admin_cron_paused()}</span>
						{/if}
					</span>
				{:else}
					<span class="muted">{m.admin_unread_database()}</span>
				{/if}
			</span>
		</a>
	</li>
{/snippet}

{#snippet rows(parts: LedgerPart[])}
	{#each parts as part (part)}
		{@render rowOf[part]()}
	{/each}
{/snippet}

<ul class="ledger" aria-label={m.admin_ledger_label()}>
	{@render rows(shownRows)}
</ul>
{#if quietRows.length > 0}
	<details class="quiet">
		<summary>{m.admin_ledger_quiet({ count: quietRows.length })}</summary>
		<ul class="ledger" aria-label={m.admin_ledger_quiet({ count: quietRows.length })}>
			{@render rows(quietRows)}
		</ul>
	</details>
{/if}

<section class="usage" aria-labelledby="admin-usage">
	<h2 id="admin-usage">{m.admin_usage_title()}</h2>
	<ul class="ledger">
		{#if usage}
			<li>
				<div class="row">
					<h3>{m.admin_usage_activity()}</h3>
					<span class="facts">
						<span class="fact">
							<span class="figure">{usage.active_7d}/{usage.households}</span>
							{m.admin_usage_active_7d()}
						</span>
						<span class="fact">
							<span class="figure">{usage.active_30d}</span>
							{m.admin_usage_active_30d()}
						</span>
						{@render fact(`${usage.push_members}/${usage.members}`, m.admin_usage_push())}
						{@render fact(usage.push_subscriptions, m.admin_usage_devices())}
						{#if usage.storage_bytes !== undefined}
							{@render fact(megabytes(usage.storage_bytes), m.admin_usage_storage())}
						{/if}
						<span class="note">{m.admin_usage_active_hint()}</span>
					</span>
				</div>
			</li>
			<li>
				<div class="row">
					<h3>{m.admin_usage_signups()}</h3>
					<span class="facts">
						{#each usage.signups as row (row.week)}
							<span class="fact">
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
						<span class="fact">
							<span class="figure">{data.aiCalls.last.used}/{data.aiCalls.last.limit}</span>
							{m.admin_usage_ai_last()},
							{m.admin_usage_ai_peak({ count: data.aiCalls.peak })}
							{#if data.aiCalls.last.near}
								<span class="stamp">{m.admin_usage_near()}</span>
							{/if}
						</span>
					{:else if data.aiCallsRead}
						<span class="fact">{m.admin_usage_ai_none()}</span>
					{/if}
					{#each data.overview.quotas as quota (quota.service)}
						<span class="fact">
							<span class="figure">{quota.use.used}/{quota.use.limit}</span>
							{quotaLabel[quota.service]()},
							{m.admin_usage_peak({ count: quota.peak })}
							{#if quota.use.near}
								<span class="stamp">{m.admin_usage_near()}</span>
							{/if}
						</span>
					{/each}
					{#if isUnread('usage')}
						{@render notRead()}
					{:else}
						<span class="note">{m.admin_usage_quota_hint()}</span>
					{/if}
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
		<ActionLog actions={data.actions} />
		<p class="all"><a href={resolve('/(app)/admin/log')}>{m.admin_log_all()}</a></p>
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

	.attention li > span {
		padding: 0.35rem 0;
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

	/* Ordinary work that waits: a plain slip, so red keeps meaning broken */
	.todo {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.attention.todo h2 {
		color: inherit;
	}

	.attention.todo li {
		border-top-color: var(--color-border);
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

	.quiet {
		margin-top: 0.25rem;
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

	/* What a figure means, on a line of its own under the figures */
	.note {
		flex-basis: 100%;
		font-size: 0.85rem;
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

	.all a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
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
