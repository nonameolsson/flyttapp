<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { skippedReason, type JobRunRow } from '#lib/job-runs.ts';
	import { scrollable } from '#lib/scrollable.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The form whose request is running: its button is disabled until the answer comes back. */
	let pending = $state<string | null>(null);

	function submitting(key: string): SubmitFunction {
		return () => {
			pending = key;
			return async ({ update }) => {
				await update({ reset: false });
				pending = null;
			};
		};
	}

	const enabled = $derived(data.overview?.enabled ?? true);

	const locale = $derived(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');
	const formatTime = (iso: string) =>
		new Date(iso).toLocaleString(locale, {
			day: 'numeric',
			month: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Europe/Stockholm'
		});

	const count = (row: JobRunRow, name: string) => row.counts[name] ?? '–';

	const skippedText: Record<string, () => string> = {
		no_key: m.admin_ai_skipped_no_key,
		switched_off: m.admin_ai_skipped_switched_off
	};
	function skipped(row: JobRunRow): string | null {
		const reason = skippedReason(row);
		if (!reason) return null;
		return skippedText[reason]?.() ?? m.admin_skipped({ reason });
	}
	const runError = $derived(
		form && 'runError' in form && form.runError
			? {
					no_key: m.admin_ai_no_key,
					switched_off: m.admin_ai_remake_off,
					failed: m.admin_ai_run_failed
				}[form.runError]()
			: null
	);

	const remakeError = $derived(
		form && 'remakeError' in form
			? {
					invalid: m.admin_ai_remake_invalid,
					no_key: m.admin_ai_no_key,
					switched_off: m.admin_ai_remake_off,
					not_found: m.admin_ai_remake_not_found,
					no_text: m.admin_ai_remake_no_text,
					failed: m.admin_ai_remake_failed
				}[form.remakeError ?? 'failed']()
			: null
	);
</script>

<svelte:head>
	<title>{m.admin_nav_ai()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_ai()}</h1>
<p class="muted">{m.admin_ai_intro()}</p>

<section class="card" aria-labelledby="admin-ai-status">
	<h2 id="admin-ai-status">{m.admin_ai_status_title()}</h2>
	<ul class="checks">
		<li>
			<code>ANTHROPIC_API_KEY</code>
			{#if data.keySet}
				<span class="stamp good">{m.admin_env_set()}</span>
			{:else}
				<span class="badge muted">{m.admin_env_off()}</span>
			{/if}
		</li>
		<li>
			{m.admin_ai_switch_label()}
			{#if enabled}
				<span class="stamp good">{m.admin_ai_on()}</span>
			{:else}
				<span class="stamp">{m.admin_ai_off()}</span>
			{/if}
		</li>
	</ul>
	{#if !data.keySet}
		<p class="muted small">{m.admin_ai_no_key()}</p>
	{/if}
	<form method="POST" action="?/toggle" use:enhance={submitting('toggle')}>
		<input type="hidden" name="enabled" value={enabled ? 'false' : 'true'} />
		<button
			type="submit"
			class={enabled ? 'secondary' : undefined}
			disabled={pending === 'toggle' || !data.overview}
		>
			{enabled ? m.admin_ai_turn_off() : m.admin_ai_turn_on()}
		</button>
	</form>
	<p class="muted small">{m.admin_ai_switch_hint()}</p>
	{#if form && 'toggleError' in form}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
	<p class="muted small">
		{m.admin_ai_models({
			small: data.models.small,
			large: data.models.large,
			calls: data.callsPerRun
		})}
	</p>
</section>

<section class="card" aria-labelledby="admin-ai-summaries">
	<h2 id="admin-ai-summaries">{m.admin_ai_summaries_title()}</h2>
	{#if data.overview}
		<dl class="figures">
			<div>
				<dt>{m.admin_ai_last_24h()}</dt>
				<dd class="figure">{data.overview.summaries_24h}</dd>
			</div>
			<div>
				<dt>{m.admin_ai_last_7d()}</dt>
				<dd class="figure">{data.overview.summaries_7d}</dd>
			</div>
			<div>
				<dt>{m.admin_ai_total()}</dt>
				<dd class="figure">{data.overview.summaries_total}</dd>
			</div>
			<div>
				<dt>{m.admin_ai_pending()}</dt>
				<dd class="figure">{data.overview.pending}</dd>
			</div>
		</dl>
	{:else}
		<p class="muted">{m.error_generic()}</p>
	{/if}
	<p class="muted small">{m.admin_ai_spend_hint()}</p>
</section>

<section class="card" aria-labelledby="admin-ai-runs">
	<h2 id="admin-ai-runs">{m.admin_ai_runs_title()}</h2>
	{#if data.runs === null}
		<p class="muted">{m.error_generic()}</p>
	{:else if data.runs.length === 0}
		<p class="muted">{m.admin_ai_runs_empty()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_ai_col_made()}</th>
						<th scope="col">{m.admin_ai_col_reused()}</th>
						<th scope="col">{m.admin_col_failed()}</th>
						<th scope="col">{m.admin_ai_col_left()}</th>
						<th scope="col">{m.admin_col_result()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.runs as run (run.run_id)}
						{@const skip = skipped(run)}
						<tr>
							<th scope="row" class="nowrap">{formatTime(run.started_at)}</th>
							<td class="figure">{skip ? '–' : count(run, 'made')}</td>
							<td class="figure">{skip ? '–' : count(run, 'reused')}</td>
							<td class="figure">{skip ? '–' : count(run, 'failed')}</td>
							<td class="figure">{skip ? '–' : count(run, 'left')}</td>
							<td>
								{#if run.errors}
									<span class="error">{run.errors}</span>
								{:else if skip}
									<span class="muted">{skip}</span>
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
	<p class="muted small">{m.admin_ai_runs_hint({ calls: data.callsPerRun })}</p>
	<form method="POST" action="?/run" use:enhance={submitting('run')}>
		<button type="submit" disabled={pending === 'run' || !data.keySet || !enabled}>
			{pending === 'run' ? m.admin_ai_running() : m.admin_ai_run_now()}
		</button>
	</form>
	<p class="muted small">{m.admin_ai_run_hint({ calls: data.callsPerRun })}</p>
	{#if runError}
		<p class="error" role="alert">{runError}</p>
	{/if}
	{#if form && 'ran' in form && form.ran}
		<p class={form.ran.error ? 'error' : 'success'} role="status">
			{m.admin_ai_ran({
				made: form.ran.made,
				reused: form.ran.reused,
				failed: form.ran.failed,
				left: form.ran.left,
				seconds: form.ran.seconds
			})}
			{#if form.ran.error}<br />{form.ran.error}{/if}
		</p>
	{/if}
</section>

<section class="card" aria-labelledby="admin-ai-queue">
	<h2 id="admin-ai-queue">{m.admin_ai_queue_title()}</h2>
	{#if data.queue === null}
		<p class="muted">{m.error_generic()}</p>
	{:else if data.queue.queue.length === 0}
		<p class="muted">{m.admin_ai_queue_empty()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<thead>
					<tr>
						<th scope="col">#</th>
						<th scope="col">{m.admin_ai_col_listing()}</th>
						<th scope="col">{m.admin_ai_col_area()}</th>
						<th scope="col">{m.admin_ai_col_seen()}</th>
						<th scope="col">{m.admin_ai_col_reason()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.queue.queue as listing, i (listing.id)}
						<tr>
							<td class="figure">{i + 1}</td>
							<th scope="row">
								<a href="{resolve('/(app)/admin/listings')}?q={listing.id}">
									{listing.title || m.admin_ai_untitled()}
								</a>
							</th>
							<td>{listing.area ?? '–'}</td>
							<td class="nowrap">{formatTime(listing.first_seen_at)}</td>
							<td>
								{listing.changed ? m.admin_ai_reason_changed() : m.admin_ai_reason_new()}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if data.overview && data.overview.pending > data.queue.queue.length}
			<p class="muted small">
				{m.admin_ai_queue_more({ shown: data.queue.queue.length, total: data.overview.pending })}
			</p>
		{/if}
	{/if}
	<p class="muted small">{m.admin_ai_queue_hint()}</p>
</section>

<section class="card" aria-labelledby="admin-ai-recent">
	<h2 id="admin-ai-recent">{m.admin_ai_recent_title()}</h2>
	{#if data.queue === null}
		<p class="muted">{m.error_generic()}</p>
	{:else if data.queue.recent.length === 0}
		<p class="muted">{m.admin_ai_recent_empty()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_ai_col_listing()}</th>
						<th scope="col">{m.admin_ai_col_area()}</th>
						<th scope="col">{m.admin_ai_col_flags()}</th>
						<th scope="col">{m.admin_ai_col_model()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.queue.recent as summary (summary.id)}
						<tr>
							<td class="nowrap">{formatTime(summary.created_at)}</td>
							<th scope="row">
								<a href="{resolve('/(app)/admin/listings')}?q={summary.id}">
									{summary.title || m.admin_ai_untitled()}
								</a>
							</th>
							<td>{summary.area ?? '–'}</td>
							<td class="figure">{summary.flags}</td>
							<td><code>{summary.model}</code></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<section class="card" aria-labelledby="admin-ai-remake">
	<h2 id="admin-ai-remake">{m.admin_ai_remake_title()}</h2>
	<form method="POST" action="?/remake" use:enhance={submitting('remake')}>
		<label>
			{m.admin_ai_remake_label()}
			<input name="listing" required autocomplete="off" />
		</label>
		<button type="submit" disabled={pending === 'remake'}>{m.admin_ai_remake_button()}</button>
	</form>
	<p class="muted small">{m.admin_ai_remake_hint()}</p>
	{#if remakeError}
		<p class="error" role="alert">{remakeError}</p>
	{/if}
	{#if form && 'remade' in form && form.remade}
		<div role="status">
			<p class="success">{m.admin_ai_remade({ count: form.remade.listings })}</p>
			<p>{form.remade.text}</p>
			{#if form.remade.flags.length > 0}
				<ul>
					{#each form.remade.flags as flag, i (i)}
						<li>
							{flag.text}{#if flag.quote}<q class="muted">{flag.quote}</q>{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</section>

<style>
	.figures {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
		gap: 0.75rem;
		margin: 0 0 0.5rem;
	}

	.figures dd {
		margin: 0;
		font-size: 1.5rem;
	}

	.figures dt {
		font-size: 0.85rem;
	}

	q {
		display: block;
		font-style: italic;
	}
</style>
