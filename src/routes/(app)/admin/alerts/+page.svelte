<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { scrollable } from '#lib/scrollable.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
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
</script>

<svelte:head>
	<title>{m.admin_nav_alerts()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_alerts()}</h1>

<section class="card" aria-labelledby="admin-alerts-send">
	<h2 id="admin-alerts-send">{m.admin_alerts_send_title()}</h2>
	<div class="actions">
		<form method="POST" action="?/alerts" use:enhance={submitting('alerts')} class="inline">
			<button type="submit" disabled={pending === 'alerts'}>
				{m.admin_alerts_run()}
			</button>
		</form>
		<form method="POST" action="?/testPush" use:enhance={submitting('test')} class="inline">
			<button type="submit" class="secondary" disabled={pending === 'test'}>
				{m.admin_test_push()}
			</button>
		</form>
	</div>
	<p class="muted small">{m.admin_alerts_hint()}</p>
	{#if form && 'testResult' in form}
		{#if form.testResult === 'sent'}
			<p role="status" class={form.testDevices ? 'success' : 'muted'}>
				{form.testDevices
					? m.admin_test_sent({ count: form.testDevices })
					: m.admin_test_no_devices()}
			</p>
		{:else if form.testResult === 'off'}
			<p class="error" role="alert">{m.admin_push_off()}</p>
		{:else}
			<p class="error" role="alert">{m.error_generic()}</p>
		{/if}
	{/if}
	{#if form && 'alertsError' in form && form.alertsError}
		<p class="error" role="alert">{form.alertsError}</p>
	{/if}
	{#if form && 'alertsRun' in form && form.alertsRun}
		<p role="status" class="success">
			{m.admin_alerts_done({
				sent: form.alertsRun.sent,
				recorded: form.alertsRun.recorded,
				held: form.alertsRun.held
			})}
		</p>
	{/if}
</section>

<section class="card" aria-labelledby="admin-alerts-history">
	<h2 id="admin-alerts-history">{m.admin_alerts_history_title()}</h2>
	{#if data.alertRuns.length === 0}
		<p class="muted">{m.admin_alerts_empty()}</p>
	{:else}
		<div class="table-wrap" {@attach scrollable}>
			<table class="admin-table">
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_col_members()}</th>
						<th scope="col">{m.admin_col_sent()}</th>
						<th scope="col">{m.admin_col_held()}</th>
						<th scope="col">{m.admin_col_failed()}</th>
						<th scope="col">{m.admin_col_result()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.alertRuns as run (run.id)}
						<tr>
							<td class="nowrap">{formatTime(run.started_at)}</td>
							<td class="figure">{run.members ?? '–'}</td>
							<td class="figure">{run.sent ?? '–'}</td>
							<td class="figure">{run.held ?? '–'}</td>
							<td class="figure">{run.failed ?? '–'}</td>
							<td>
								{#if run.errors}
									<span class="error">{run.errors}</span>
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
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}
</style>
