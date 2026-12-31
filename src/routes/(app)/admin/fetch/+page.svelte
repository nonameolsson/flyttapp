<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { adminTime } from '#lib/admin-dates.ts';
	import { AdminForms } from '#lib/admin-forms.svelte.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { latestByStage, skippedReason } from '#lib/job-runs.ts';
	import { stageErrorText, stageLabel } from '#lib/stage-errors.ts';
	import { fetchErrorKind, type FetchErrorKind, type SourceState } from '#lib/source-status.ts';
	import { scrollable } from '#lib/scrollable.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { FetchedSourceName } from '#lib/supabase/database.types.ts';
	import RunError from '../RunError.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const landlordNames = $derived(new Map(data.landlords.map((l) => [l.id, l.name])));
	const source = (name: string) =>
		landlordNames.get(name) ??
		(name in sourceLabel ? sourceLabel[name as FetchedSourceName]() : name);

	/** What each kind of failure means, and what an admin can do about it. */
	const errorTitle: Record<FetchErrorKind, () => string> = {
		unknown_source: m.admin_err_unknown_source_title,
		saving: m.admin_err_saving_title,
		database_read: m.admin_err_database_read_title,
		blocked: m.admin_err_blocked_title,
		moved: m.admin_err_moved_title,
		site_down: m.admin_err_site_down_title,
		layout: m.admin_err_layout_title,
		network: m.admin_err_network_title,
		other: m.admin_err_other_title
	};
	const errorFix = (kind: FetchErrorKind, name: string): string =>
		({
			unknown_source: () => m.admin_err_unknown_source_fix({ source: name }),
			saving: m.admin_err_saving_fix,
			database_read: m.admin_err_database_read_fix,
			blocked: m.admin_err_blocked_fix,
			moved: m.admin_err_moved_fix,
			site_down: m.admin_err_site_down_fix,
			layout: m.admin_err_layout_fix,
			network: m.admin_err_network_fix,
			other: m.admin_err_other_fix
		})[kind]();

	const stateLabel: Record<SourceState, () => string> = {
		ok: m.admin_state_ok,
		failing: m.admin_state_failing,
		paused: m.admin_state_paused,
		unused: m.admin_state_unused,
		waiting: m.admin_state_waiting
	};

	// The latest result of each stage after the fetch (issue #118).
	const stages = $derived(latestByStage(data.jobRuns));

	const pausedNames = $derived(new Set(data.paused.map((pause) => pause.source)));
	/** Sources that can be paused: every known one not already paused. */
	const pausable = $derived(data.sources.filter((name) => !pausedNames.has(name)));

	const forms = new AdminForms();

	/** The card whose form was sent, where its answer is shown. */
	let from = $state<'status' | 'own'>('own');
	const sent = (place: typeof from, key: string, reset = false): SubmitFunction => {
		const submit = forms.submit(key, { reset });
		return (input) => {
			from = place;
			return submit(input);
		};
	};
</script>

<svelte:head>
	<title>{m.admin_nav_fetch()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet fetchAnswer()}
	{#if form && 'fetchError' in form && form.fetchError}
		{@const kind = fetchErrorKind(form.fetchError)}
		<div role="alert" data-answer>
			<RunError title={errorTitle[kind]()} raw={form.fetchError} />
			<p class="small">{errorFix(kind, form.fetchSource ?? '–')}</p>
		</div>
	{/if}
	{#if form && 'fetched' in form && form.fetched}
		<div role="status" data-answer>
			<p class="success">{m.admin_fetch_done({ seconds: form.fetched.seconds })}</p>
			{#if form.fetched.results.length === 0}
				<p class="muted">{m.admin_fetch_nothing()}</p>
			{:else}
				<div class="table-wrap" {@attach scrollable}>
					<table class="admin-table">
						<thead>
							<tr>
								<th scope="col">{m.admin_col_source()}</th>
								<th scope="col">{m.admin_col_found()}</th>
								<th scope="col">{m.admin_col_new()}</th>
								<th scope="col">{m.admin_col_result()}</th>
							</tr>
						</thead>
						<tbody>
							{#each form.fetched.results as result (result.source)}
								<tr>
									<th scope="row">{source(result.source)}</th>
									<td class="figure">{result.found}</td>
									<td class="figure">{result.new}</td>
									<td>
										{#if result.error}
											<RunError
												title={errorTitle[fetchErrorKind(result.error)]()}
												raw={result.error}
											/>
										{:else if result.paused}
											<span class="muted">{m.admin_paused_short()}</span>
										{:else if result.skipped}
											<span class="muted">{m.admin_skipped({ reason: result.skipped })}</span>
										{:else}
											<span class="success">{m.admin_ok()}</span>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet pauseAnswer()}
	{#if form && 'pauseError' in form}
		<p class="error" role="alert" data-answer>{m.error_generic()}</p>
	{:else if form && 'paused' in form && form.paused}
		<p class="success" role="status" data-answer>
			{m.admin_paused_done({ source: source(form.paused) })}
		</p>
	{:else if form && 'resumed' in form && form.resumed}
		<p class="success" role="status" data-answer>
			{m.admin_resumed_done({ source: source(form.resumed) })}
		</p>
	{/if}
{/snippet}

<h1>{m.admin_nav_fetch()}</h1>

<section class="card" aria-labelledby="admin-status">
	<h2 id="admin-status">{m.admin_status_title()}</h2>
	<p class="muted small">{m.admin_status_hint()}</p>
	{#if from === 'status'}
		{@render fetchAnswer()}
		{@render pauseAnswer()}
	{/if}
	{#if !data.sourceStatus}
		<p class="muted">{m.admin_status_empty()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table status-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_source()}</th>
						<th scope="col">{m.admin_col_state()}</th>
						<th scope="col">{m.admin_col_last_ok()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.sourceStatus as status (status.source)}
						{@const explained =
							status.kind && (status.state === 'failing' || status.state === 'unused')}
						<tr class:has-detail={explained}>
							<th scope="row">{source(status.source)}</th>
							<td>
								<span
									class="state"
									class:error={status.state === 'failing'}
									class:success={status.state === 'ok'}
									class:muted={status.state !== 'failing' && status.state !== 'ok'}
								>
									{stateLabel[status.state]()}
								</span>
							</td>
							<td class="nowrap">
								{status.lastOkAt ? adminTime(status.lastOkAt) : m.admin_last_ok_never()}
							</td>
						</tr>
						{#if explained && status.kind}
							<tr class="detail">
								<td colspan="3">
									{#if status.state === 'failing'}
										<p class="detail-title error">{errorTitle[status.kind]()}</p>
										{#if status.failingSince}
											<p class="small muted">
												{m.admin_failing_streak({
													count: status.failuresInRow,
													since: adminTime(status.failingSince)
												})}
											</p>
										{/if}
										<p class="small">
											<strong>{m.admin_error_fix()}:</strong>
											{errorFix(status.kind, status.source)}
										</p>
										{#if pausable.includes(status.source)}
											{@const name = source(status.source)}
											<div class="row-actions">
												<form
													method="POST"
													action="?/pause"
													use:enhance={sent('status', `pause-${status.source}`)}
													class="inline"
												>
													<input type="hidden" name="source" value={status.source} />
													<button
														type="submit"
														class="secondary"
														disabled={forms.pending === `pause-${status.source}`}
													>
														{m.admin_pause_named({ source: name })}
													</button>
												</form>
												<form
													method="POST"
													action="?/fetch"
													use:enhance={sent('status', `fetch-${status.source}`)}
													class="inline"
												>
													<input type="hidden" name="source" value={status.source} />
													<button
														type="submit"
														class="secondary"
														disabled={forms.pending === `fetch-${status.source}`}
														aria-label={m.admin_fetch_again_named({ source: name })}
													>
														{forms.pending === `fetch-${status.source}`
															? m.admin_fetch_running()
															: m.admin_fetch_again()}
													</button>
												</form>
											</div>
										{/if}
									{:else}
										<p class="small muted">{m.admin_unused_note()}</p>
									{/if}
									<details class="small">
										<summary>{m.admin_error_raw()}</summary>
										<code>{status.error}</code>
									</details>
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<section class="card" aria-labelledby="admin-stages">
	<h2 id="admin-stages">{m.admin_stages_title()}</h2>
	<p class="muted small">{m.admin_stages_hint()}</p>
	{#if stages.length === 0}
		<p class="muted">{m.admin_stages_empty()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table status-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_stage()}</th>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_col_result()}</th>
					</tr>
				</thead>
				<tbody>
					{#each stages as row (row.stage)}
						{@const skipped = skippedReason(row)}
						<tr class:has-detail={!!row.errors}>
							<th scope="row">{stageLabel[row.stage]()}</th>
							<td class="nowrap">{adminTime(row.started_at)}</td>
							<td>
								{#if row.errors}
									<span class="state error">{m.admin_state_failing()}</span>
								{:else if skipped}
									<span class="muted">{m.admin_skipped({ reason: skipped })}</span>
								{:else}
									<span class="success">{m.admin_ok()}</span>
								{/if}
							</td>
						</tr>
						{#if row.errors}
							{@const text = stageErrorText(row.stage, row.errors)}
							<tr class="detail">
								<td colspan="3">
									<p class="detail-title error">{text.title}</p>
									<p class="small">
										<strong>{m.admin_error_fix()}:</strong>
										{text.fix}
									</p>
									<details class="small" open>
										<summary>{m.admin_error_raw()}</summary>
										<code>{row.errors}</code>
									</details>
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<section class="card" aria-labelledby="admin-fetch">
	<h2 id="admin-fetch">{m.admin_fetch_title()}</h2>
	<form method="POST" action="?/fetch" use:enhance={sent('own', 'fetch')} class="run-form">
		<label>
			{m.admin_fetch_source()}
			<select name="source">
				<option value="">{m.admin_fetch_all()}</option>
				{#each data.sources as name (name)}
					<option value={name}>
						{pausedNames.has(name) ? m.admin_paused_option({ source: source(name) }) : source(name)}
					</option>
				{/each}
			</select>
		</label>
		<button type="submit" disabled={forms.pending === 'fetch'}>
			{forms.pending === 'fetch' ? m.admin_fetch_running() : m.admin_fetch_run()}
		</button>
	</form>
	<p class="muted small">{m.admin_fetch_hint()}</p>
	{#if from === 'own'}{@render fetchAnswer()}{/if}
</section>

<section class="card" aria-labelledby="admin-pause">
	<h2 id="admin-pause">{m.admin_pause_title()}</h2>
	<p class="muted small">{m.admin_pause_hint()}</p>
	{#if pausable.length > 0}
		<form method="POST" action="?/pause" use:enhance={sent('own', 'pause', true)} class="run-form">
			<label>
				{m.admin_fetch_source()}
				<select name="source" required>
					<option value="">{m.admin_pause_choose()}</option>
					{#each pausable as name (name)}
						<option value={name}>{source(name)}</option>
					{/each}
				</select>
			</label>
			<label>
				{m.admin_pause_reason()}
				<input name="reason" maxlength="500" autocomplete="off" />
			</label>
			<button type="submit" disabled={forms.pending === 'pause'}>{m.admin_pause_button()}</button>
		</form>
	{/if}
	{#if from === 'own'}{@render pauseAnswer()}{/if}
	{#if data.paused.length === 0}
		<p class="muted">{m.admin_paused_none()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_source()}</th>
						<th scope="col">{m.admin_col_paused_at()}</th>
						<th scope="col">{m.admin_col_reason()}</th>
						<td></td>
					</tr>
				</thead>
				<tbody>
					{#each data.paused as pause (pause.source)}
						<tr>
							<th scope="row">{source(pause.source)}</th>
							<td class="nowrap">{adminTime(pause.paused_at)}</td>
							<td>{pause.reason ?? '–'}</td>
							<td>
								<form
									method="POST"
									action="?/resume"
									use:enhance={sent('own', `resume-${pause.source}`)}
								>
									<input type="hidden" name="source" value={pause.source} />
									<button
										type="submit"
										class="secondary"
										disabled={forms.pending === `resume-${pause.source}`}
										aria-label={m.admin_resume_label({ source: source(pause.source) })}
									>
										{m.admin_resume_button()}
									</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<section class="card" aria-labelledby="admin-history">
	<h2 id="admin-history">{m.admin_history_title()}</h2>
	{#if data.scrapeRuns.length === 0}
		<p class="muted">{m.admin_history_empty()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_col_source()}</th>
						<th scope="col">{m.admin_col_result()}</th>
						<th scope="col">{m.admin_col_found()}</th>
						<th scope="col">{m.admin_col_new()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.scrapeRuns as run (run.id)}
						<tr>
							<td class="nowrap">{adminTime(run.started_at)}</td>
							<th scope="row">{source(run.source)}</th>
							<td>
								{#if run.errors}
									<RunError title={errorTitle[fetchErrorKind(run.errors)]()} raw={run.errors} />
								{:else if run.skipped === 'paused'}
									<span class="muted">{m.admin_paused_short()}</span>
								{:else if run.found === null}
									<span class="muted">{m.admin_skipped_short()}</span>
								{:else}
									<span class="success">{m.admin_ok()}</span>
								{/if}
							</td>
							<td class="figure">{run.found ?? '–'}</td>
							<td class="figure">{run.new ?? '–'}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	.run-form {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.75rem;
		margin-bottom: 0.5rem;
	}

	.run-form label {
		flex: 1 1 12rem;
	}

	/* A failing source's explanation sits under its row, as part of it. */
	.status-table tr.has-detail > * {
		border-bottom: none;
	}

	.detail td {
		padding-top: 0;
	}

	.detail p {
		margin: 0 0 0.35rem;
		max-width: 60ch;
	}

	.detail-title {
		font-weight: 700;
	}

	.detail code {
		display: block;
		margin-top: 0.25rem;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	.admin-table button {
		white-space: nowrap;
	}

	.row-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-block: 0.5rem 0.25rem;
	}
</style>
