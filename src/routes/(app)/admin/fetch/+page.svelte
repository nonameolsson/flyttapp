<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { FetchedSourceName } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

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

	let running = $state(false);

	const submitting: SubmitFunction = () => {
		running = true;
		return async ({ update }) => {
			await update({ reset: false });
			running = false;
		};
	};
</script>

<svelte:head>
	<title>{m.admin_nav_fetch()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_fetch()}</h1>

<section class="card" aria-labelledby="admin-fetch">
	<h2 id="admin-fetch">{m.admin_fetch_title()}</h2>
	<form method="POST" action="?/fetch" use:enhance={submitting} class="run-form">
		<label>
			{m.admin_fetch_source()}
			<select name="source">
				<option value="">{m.admin_fetch_all()}</option>
				{#each data.sources as name (name)}
					<option value={name}>{source(name)}</option>
				{/each}
			</select>
		</label>
		<button type="submit" disabled={running}>
			{running ? m.admin_fetch_running() : m.admin_fetch_run()}
		</button>
	</form>
	<p class="muted small">{m.admin_fetch_hint()}</p>
	{#if form && 'fetchError' in form && form.fetchError}
		<p class="error" role="alert">{form.fetchError}</p>
	{/if}
	{#if form && 'fetched' in form && form.fetched}
		<div role="status">
			<p class="success">{m.admin_fetch_done({ seconds: form.fetched.seconds })}</p>
			{#if form.fetched.results.length === 0}
				<p class="muted">{m.admin_fetch_nothing()}</p>
			{:else}
				<div class="table-wrap">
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
											<span class="error">{result.error}</span>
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
</section>

<section class="card" aria-labelledby="admin-history">
	<h2 id="admin-history">{m.admin_history_title()}</h2>
	{#if data.scrapeRuns.length === 0}
		<p class="muted">{m.admin_history_empty()}</p>
	{:else}
		<div class="table-wrap">
			<table class="admin-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_col_source()}</th>
						<th scope="col">{m.admin_col_found()}</th>
						<th scope="col">{m.admin_col_new()}</th>
						<th scope="col">{m.admin_col_result()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.scrapeRuns as run (run.id)}
						<tr>
							<td class="nowrap">{formatTime(run.started_at)}</td>
							<th scope="row">{source(run.source)}</th>
							<td class="figure">{run.found ?? '–'}</td>
							<td class="figure">{run.new ?? '–'}</td>
							<td>
								{#if run.errors}
									<span class="error">{run.errors}</span>
								{:else if run.found === null}
									<span class="muted">{m.admin_skipped_short()}</span>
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
</style>
