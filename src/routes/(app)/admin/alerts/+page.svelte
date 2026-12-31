<script lang="ts">
	import { enhance } from '$app/forms';
	import { adminTime } from '#lib/admin-dates.ts';
	import { AdminForms } from '#lib/admin-forms.svelte.ts';
	import { confirmed } from '#lib/optimistic/optimistic.svelte.ts';
	import { scrollable } from '#lib/scrollable.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { stageErrorText } from '#lib/stage-errors.ts';
	import RunError from '../RunError.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const forms = new AdminForms();
</script>

<svelte:head>
	<title>{m.admin_nav_alerts()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_alerts()}</h1>

<section class="card" aria-labelledby="admin-alerts-send">
	<h2 id="admin-alerts-send">{m.admin_alerts_send_title()}</h2>
	<div class="actions">
		<form method="POST" action="?/testPush" use:enhance={forms.submit('test')} class="inline">
			<button type="submit" disabled={forms.pending === 'test'}>
				{m.admin_test_push()}
			</button>
		</form>
		<form
			method="POST"
			action="?/alerts"
			use:enhance={confirmed(m.admin_alerts_confirm, forms.submit('alerts'))}
			class="inline"
		>
			<button type="submit" class="secondary" disabled={forms.pending === 'alerts'}>
				{m.admin_alerts_run()}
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
		{@const text = stageErrorText('alerts', form.alertsError)}
		<div role="alert">
			<RunError title={text.title} raw={form.alertsError} />
			<p class="small">{text.fix}</p>
		</div>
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
						<th scope="col">{m.admin_col_result()}</th>
						<th scope="col">{m.admin_col_members()}</th>
						<th scope="col">{m.admin_col_sent()}</th>
						<th scope="col">{m.admin_col_held()}</th>
						<th scope="col">{m.admin_col_failed()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.alertRuns as run (run.id)}
						<tr>
							<td class="nowrap">{adminTime(run.started_at)}</td>
							<td>
								{#if run.errors}
									<RunError title={stageErrorText('alerts', run.errors).title} raw={run.errors} />
								{:else}
									<span class="success">{m.admin_ok()}</span>
								{/if}
							</td>
							<td class="figure">{run.members ?? '–'}</td>
							<td class="figure">{run.sent ?? '–'}</td>
							<td class="figure">{run.held ?? '–'}</td>
							<td class="figure">{run.failed ?? '–'}</td>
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
