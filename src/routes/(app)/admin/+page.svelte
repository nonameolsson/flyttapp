<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { isFetched } from '#lib/landlords.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { FetchedSourceName } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const locale = $derived(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');
	const formatTime = (iso: string | null) =>
		iso
			? new Date(iso).toLocaleString(locale, {
					dateStyle: 'short',
					timeStyle: 'short',
					timeZone: 'Europe/Stockholm'
				})
			: '–';

	const landlordNames = $derived(new Map(data.landlords.map((l) => [l.id, l.name])));
	const source = (name: string) =>
		landlordNames.get(name) ??
		(name in sourceLabel ? sourceLabel[name as FetchedSourceName]() : name);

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

	const missingMigrations = $derived(data.migrations.filter((row) => row.applied === false));
	const envProblems = $derived(data.env.filter((row) => row.state !== 'set' && row.required));
</script>

<svelte:head>
	<title>{m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_title()}</h1>
<p class="muted">{m.admin_intro()}</p>

<!-- Run a fetch -->
<section class="card" aria-labelledby="admin-fetch">
	<h2 id="admin-fetch">{m.admin_fetch_title()}</h2>
	<form method="POST" action="?/fetch" use:enhance={submitting('fetch')} class="admin-row">
		<label>
			{m.admin_fetch_source()}
			<select name="source">
				<option value="">{m.admin_fetch_all()}</option>
				{#each data.sources as name (name)}
					<option value={name}>{source(name)}</option>
				{/each}
			</select>
		</label>
		<button type="submit" disabled={pending === 'fetch'}>
			{pending === 'fetch' ? m.admin_fetch_running() : m.admin_fetch_run()}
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

<!-- Fetch history -->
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

<!-- Households and search areas -->
<section class="card" aria-labelledby="admin-households">
	<h2 id="admin-households">{m.admin_households_title()}</h2>
	{#if form && 'householdRemoved' in form && form.householdRemoved}
		<p role="status" class="success">{m.admin_household_removed()}</p>
	{/if}
	<ul class="households">
		{#each data.households as household (household.id)}
			<li class="household">
				<h3>{household.name}</h3>
				<p class="muted small">
					{m.admin_household_meta({
						created: formatTime(household.created_at),
						listings: household.listings,
						latest: formatTime(household.last_listing_at)
					})}
				</p>
				<p class="people">
					{#each household.members as member (member.email)}
						<span class="person">
							{member.display_name ? `${member.display_name} · ` : ''}{member.email}
							{#if member.admin}<span class="stamp status">{m.admin_badge()}</span>{/if}
						</span>
					{/each}
					{#each household.invitations as invitation (invitation.email)}
						<span class="person">
							{invitation.email}
							<span class="stamp status">{m.household_waiting()}</span>
						</span>
					{/each}
				</p>

				{#if household.areas.length === 0}
					<p class="muted">{m.admin_no_areas()}</p>
				{:else}
					<ul class="areas">
						{#each household.areas as area (area.id)}
							<li>
								<span>
									<strong>{area.name}</strong>
									<span class="muted small">
										{area.center_lat}, {area.center_lng}
										{#if area.qasa_area}· {source('qasa')} {area.qasa_area}{/if}
										{#each area.landlords as landlord (landlord)}· {source(landlord)}{/each}
									</span>
								</span>
								<form
									method="POST"
									action="?/removeArea"
									use:enhance={submitting(`remove-${area.id}`)}
									class="inline"
								>
									<input type="hidden" name="id" value={area.id} />
									<input type="hidden" name="household" value={household.id} />
									<button
										type="submit"
										class="link"
										disabled={pending === `remove-${area.id}`}
										aria-label={m.admin_area_remove_named({ name: area.name })}
									>
										{m.admin_area_remove()}
									</button>
								</form>
							</li>
						{/each}
					</ul>
				{/if}

				<details>
					<summary>{m.admin_area_add_title()}</summary>
					<form method="POST" action="?/addArea" use:enhance={submitting(`add-${household.id}`)}>
						<input type="hidden" name="household" value={household.id} />
						<div class="row">
							<label>
								{m.area_name_label()}
								<input name="name" maxlength="100" required />
							</label>
							<label>
								{m.area_center_label()}
								<input name="center" inputmode="decimal" placeholder="55.5565, 14.3532" required />
							</label>
						</div>
						<label class="checkbox">
							<input type="checkbox" name="qasa" checked />
							{m.area_qasa_label()}
						</label>
						<label>
							{m.area_qasa_area_label()}
							<input
								name="qasa_area"
								maxlength="103"
								placeholder="se/…"
								autocapitalize="off"
								spellcheck="false"
							/>
						</label>
						{#each data.landlords as landlord (landlord.id)}
							<label class="checkbox">
								<input type="checkbox" name="landlords" value={landlord.id} />
								<span>
									{m.area_landlord_option({
										landlord: landlord.name,
										municipality: landlord.municipality
									})}
									<span class="muted small">
										· {isFetched(landlord.id) ? m.landlord_fetched() : m.landlord_listed()}
									</span>
								</span>
							</label>
						{/each}
						<button type="submit" class="secondary" disabled={pending === `add-${household.id}`}>
							{m.area_add()}
						</button>
					</form>
				</details>

				{#if form && 'household' in form && form.household === household.id}
					{#if 'areaError' in form && form.areaError}
						<p class="error" role="alert">{form.areaError}</p>
					{:else if 'householdError' in form && form.householdError}
						<p class="error" role="alert">{form.householdError}</p>
					{:else if 'areaSaved' in form && form.areaSaved}
						<p role="status" class="success">{m.area_saved()}</p>
					{:else if 'areaRemoved' in form && form.areaRemoved}
						<p role="status" class="success">{m.admin_area_removed()}</p>
					{/if}
				{/if}

				{#if household.members.length === 0}
					<form
						method="POST"
						action="?/removeHousehold"
						use:enhance={submitting(`household-${household.id}`)}
						class="inline"
					>
						<input type="hidden" name="id" value={household.id} />
						<button type="submit" class="danger" disabled={pending === `household-${household.id}`}>
							{m.admin_household_remove()}
						</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>

	<hr class="perforation" />
	<h3>{m.admin_create_title()}</h3>
	<p class="muted small">{m.admin_create_hint()}</p>
	<form method="POST" action="?/createHousehold" use:enhance={submitting('create')}>
		<div class="row">
			<label>
				{m.household_name_label()}
				<input
					name="name"
					maxlength="100"
					required
					value={form && 'values' in form ? form.values?.name : ''}
				/>
			</label>
			<label>
				{m.login_email_label()}
				<input
					name="email"
					type="email"
					autocomplete="off"
					required
					value={form && 'values' in form ? form.values?.email : ''}
				/>
			</label>
		</div>
		<button type="submit" disabled={pending === 'create'}>{m.admin_create_submit()}</button>
		{#if form && 'createError' in form && form.createError}
			<p class="error" role="alert">{form.createError}</p>
		{/if}
		{#if form && 'created' in form && form.created}
			<p role="status" class="success">{form.created}</p>
		{/if}
	</form>
</section>

<!-- Landlords -->
<section class="card" aria-labelledby="admin-landlords">
	<h2 id="admin-landlords">{m.admin_landlords_title()}</h2>
	<p>
		{m.admin_landlords_summary({
			count: data.landlords.length,
			fetched: data.landlords.filter((l) => isFetched(l.id)).length
		})}
	</p>
	{#if data.pendingSuggestions > 0}
		<p class="warning">{m.admin_landlords_pending({ count: data.pendingSuggestions })}</p>
	{/if}
	<a class="button secondary" href={resolve('/(app)/admin/landlords')}>
		{m.admin_landlords_open()}
	</a>
</section>

<!-- Alerts -->
<section class="card" aria-labelledby="admin-alerts">
	<h2 id="admin-alerts">{m.admin_alerts_title()}</h2>
	<div class="admin-row">
		<form method="POST" action="?/testPush" use:enhance={submitting('test')} class="inline">
			<button type="submit" class="secondary" disabled={pending === 'test'}>
				{m.admin_test_push()}
			</button>
		</form>
		<form method="POST" action="?/alerts" use:enhance={submitting('alerts')} class="inline">
			<button type="submit" class="secondary" disabled={pending === 'alerts'}>
				{m.admin_alerts_run()}
			</button>
		</form>
	</div>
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
			{m.admin_alerts_done({ sent: form.alertsRun.sent, held: form.alertsRun.held })}
		</p>
	{/if}

	{#if data.alertRuns.length === 0}
		<p class="muted">{m.admin_alerts_empty()}</p>
	{:else}
		<div class="table-wrap">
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

<!-- Health check -->
<section class="card" aria-labelledby="admin-health">
	<h2 id="admin-health">{m.admin_health_title()}</h2>

	<h3>{m.admin_env_title()}</h3>
	{#if envProblems.length > 0}
		<p class="warning" role="alert">{m.admin_env_problems({ count: envProblems.length })}</p>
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
			</li>
		{/each}
	</ul>
	<p class="muted small">{m.admin_env_hint()}</p>

	<h3>{m.admin_migrations_title()}</h3>
	{#if data.migrations.some((row) => row.applied === null)}
		<p class="muted">{m.admin_migrations_unknown()}</p>
	{:else if missingMigrations.length > 0}
		<p class="warning" role="alert">
			{m.admin_migrations_missing({ count: missingMigrations.length })}
		</p>
	{:else}
		<p class="success">{m.admin_migrations_ok({ count: data.migrations.length })}</p>
	{/if}
	<ul class="checks">
		{#each data.migrations as row (row.version)}
			<li>
				<code>{row.file}</code>
				{#if row.applied === true}
					<span class="stamp good">{m.admin_applied()}</span>
				{:else if row.applied === false}
					<span class="stamp">{m.admin_not_applied()}</span>
				{/if}
			</li>
		{/each}
	</ul>

	<h3>{m.admin_cron_title()}</h3>
	{#if !data.database || data.database.cron_jobs.length === 0}
		<p class="muted">{m.admin_cron_none()}</p>
	{:else}
		<ul class="checks">
			{#each data.database.cron_jobs as job (job.id)}
				<li>
					<code>{job.name ?? job.id}</code>
					<span class="carbon">{job.schedule}</span>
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
		<div class="table-wrap">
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
							<td class="nowrap">{formatTime(response.created)}</td>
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
		<div class="table-wrap">
			<table class="admin-table">
				<caption>{m.admin_cron_runs_title()}</caption>
				<thead>
					<tr>
						<th scope="col">{m.admin_col_time()}</th>
						<th scope="col">{m.admin_col_status()}</th>
						<th scope="col">{m.admin_col_result()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.database.cron_runs as run, i (i)}
						<tr>
							<td class="nowrap">{formatTime(run.start_time)}</td>
							<td>{run.status ?? '–'}</td>
							<td class="muted small">{run.message ?? ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	h3 {
		margin: 1rem 0 0.25rem;
	}

	.admin-row {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.75rem;
	}

	.table-wrap {
		overflow-x: auto;
		margin-top: 0.5rem;
	}

	.admin-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.9rem;
	}

	.admin-table caption {
		text-align: left;
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		font-size: 0.8rem;
		color: var(--color-muted);
		padding: 0.5rem 0 0.25rem;
	}

	.admin-table th,
	.admin-table td {
		text-align: left;
		vertical-align: top;
		padding: 0.35rem 0.5rem 0.35rem 0;
		border-bottom: 1px solid var(--color-border);
	}

	.admin-table thead th {
		font-family: var(--font-label);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.admin-table tbody th {
		font-weight: 500;
	}

	.figure,
	.carbon {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	.nowrap {
		white-space: nowrap;
	}

	.households {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.household {
		border-top: 1px solid var(--color-border);
		padding: 0.75rem 0;
		display: grid;
		gap: 0.5rem;
	}

	.household h3 {
		margin: 0;
	}

	.household p {
		margin: 0;
	}

	.people {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		overflow-wrap: anywhere;
	}

	.areas,
	.checks {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.areas li,
	.checks li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
		padding: 0.3rem 0;
		border-bottom: 1px dashed var(--color-border);
	}

	.checks li {
		justify-content: flex-start;
	}

	.checks code {
		overflow-wrap: anywhere;
	}

	.household details form {
		margin-top: 0.5rem;
	}
</style>
