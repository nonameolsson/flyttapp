<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { adminDate } from '#lib/admin-dates.ts';
	import { AdminForms } from '#lib/admin-forms.svelte.ts';
	import {
		boioUrl,
		fetchText,
		isFetched,
		queueAnswer,
		type LandlordErrors
	} from '#lib/landlords.ts';
	import type { AdapterRequest } from '#lib/server/adapter-issue.ts';
	import { confirmed } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Filters the catalog by name, municipality or id; it holds about 200 landlords. */
	let query = $state('');
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (q === '') return data.landlords;
		return data.landlords.filter((l) =>
			[l.name, l.id, l.municipality, ...(l.municipalities ?? [])].some((text) =>
				text.toLowerCase().includes(q)
			)
		);
	});

	const forms = new AdminForms();

	/** Where in the list a landlord was removed, so the answer stands in its place. */
	let removedAt = $state<number | null>(null);

	/** Whether the form for a new landlord is open; it stays so while it is sent. */
	let adding = $state(untrack(() => !!form && 'key' in form && form.key === 'new'));

	/** Forms opened so far. A closed one is not on the page at all: with
	 * about 200 landlords they made the page slow to open. */
	const opened = new SvelteSet<string>();

	/** The rows open now: the browser's own state, kept while a form is sent. */
	const unfolded = new SvelteSet<string>(
		untrack(() => (form && 'key' in form && form.key ? [form.key] : []))
	);

	type Fields = {
		name: string;
		municipality: string;
		website: string;
		vacancy_url?: string;
		queue?: string;
		queue_url?: string;
		queue_renew_months?: string;
		queue_costs?: string;
	};

	const queueText = {
		yes: m.admin_landlord_queue_yes,
		no: m.admin_landlord_queue_no,
		unknown: m.admin_landlord_queue_unknown
	};

	/** The submitted values when this form came back with errors, else the given ones. */
	function fieldsFor(key: string, saved: Fields): Fields {
		return form && 'values' in form && form.values && form.key === key ? form.values : saved;
	}

	function errorsFor(key: string): LandlordErrors {
		return form && 'errors' in form && form.errors && form.key === key ? form.errors : {};
	}

	/** The adapter request this form's answer carries, if any. */
	function adapterFor(key: string | null): AdapterRequest | null {
		if (!form || !('adapter' in form) || !form.adapter) return null;
		if (key !== null && (!('key' in form) || form.key !== key)) return null;
		return form.adapter;
	}

	function errorFor(key: string): string | null {
		return form && 'error' in form && form.error && form.key === key ? form.error : null;
	}
</script>

{#snippet removedNote()}
	{#if form && 'removed' in form && form.removed}
		<li>
			<p role="status" class="success" data-answer>
				{m.admin_landlord_removed({ name: form.removed })}
			</p>
		</li>
	{/if}
{/snippet}

{#snippet adapterNote(adapter: AdapterRequest | null)}
	{#if adapter?.status === 'opened' || adapter?.status === 'exists'}
		<p role="status" class="small">
			{adapter.status === 'opened' ? m.admin_adapter_opened() : m.admin_adapter_exists()}
			<a href={adapter.url} target="_blank" rel="noopener noreferrer external">
				{m.admin_adapter_view()}
			</a>
		</p>
	{:else if adapter?.status === 'failed'}
		<p role="alert" class="error">{m.admin_adapter_failed()}</p>
	{:else if adapter?.status === 'off'}
		<p role="status" class="muted small">{m.admin_adapter_off()}</p>
	{/if}
{/snippet}

{#snippet fields(key: string, saved: Fields)}
	{@const values = fieldsFor(key, saved)}
	{@const errors = errorsFor(key)}
	<div class="row">
		<label>
			{m.landlord_name_label()}
			<input
				name="name"
				value={values.name}
				maxlength="100"
				required
				aria-invalid={errors.name}
				aria-describedby={errors.name ? `name-error-${key}` : undefined}
			/>
		</label>
		<label>
			{m.landlord_municipality_label()}
			<input
				name="municipality"
				value={values.municipality}
				maxlength="100"
				required
				aria-invalid={errors.municipality}
				aria-describedby={errors.municipality ? `municipality-error-${key}` : undefined}
			/>
		</label>
	</div>
	{#if errors.name}<p class="error" role="alert" id="name-error-{key}">
			{m.landlord_error_name()}
		</p>{/if}
	{#if errors.municipality}<p class="error" role="alert" id="municipality-error-{key}">
			{m.landlord_error_municipality()}
		</p>{/if}
	<label>
		{m.landlord_website_label()}
		<input
			name="website"
			value={values.website}
			inputmode="url"
			autocapitalize="off"
			spellcheck="false"
			placeholder="example.se"
			aria-invalid={errors.website}
			aria-describedby={errors.website ? `website-error-${key}` : undefined}
		/>
	</label>
	{#if errors.website}<p class="error" role="alert" id="website-error-{key}">
			{m.landlord_error_website()}
		</p>{/if}
	{#if saved.vacancy_url !== undefined}
		<label>
			{m.admin_landlord_vacancy_label()}
			<input
				name="vacancy_url"
				value={values.vacancy_url ?? ''}
				inputmode="url"
				autocapitalize="off"
				spellcheck="false"
				placeholder="example.se/lediga-lagenheter"
				aria-invalid={errors.vacancy_url}
				aria-describedby="vacancy-hint-{key}{errors.vacancy_url ? ` vacancy_url-error-${key}` : ''}"
			/>
		</label>
		<p class="muted small" id="vacancy-hint-{key}">{m.admin_landlord_vacancy_hint()}</p>
		{#if errors.vacancy_url}<p class="error" role="alert" id="vacancy_url-error-{key}">
				{m.landlord_error_website()}
			</p>{/if}

		<label>
			{m.admin_landlord_queue_label()}
			<select
				name="queue"
				class="queue-answer"
				value={values.queue || 'unknown'}
				aria-describedby="queue-hint-{key}"
			>
				{#each ['unknown', 'yes', 'no'] as const as answer (answer)}
					<option value={answer}>{queueText[answer]()}</option>
				{/each}
			</select>
		</label>
		<p class="muted small" id="queue-hint-{key}">{m.admin_landlord_queue_hint()}</p>
		<!-- Shown only with "Has a queue": without one, what stands here is not saved. -->
		<div class="queue-more">
			<label>
				{m.admin_landlord_queue_url_label()}
				<input
					name="queue_url"
					value={values.queue_url ?? ''}
					inputmode="url"
					autocapitalize="off"
					spellcheck="false"
					placeholder="example.se/bostadsko"
					aria-invalid={errors.queue_url}
					aria-describedby={errors.queue_url ? `queue_url-error-${key}` : undefined}
				/>
			</label>
			{#if errors.queue_url}<p class="error" role="alert" id="queue_url-error-{key}">
					{m.landlord_error_website()}
				</p>{/if}
			<label>
				{m.admin_landlord_queue_renew_label()}
				<input
					name="queue_renew_months"
					value={values.queue_renew_months ?? ''}
					inputmode="numeric"
					autocomplete="off"
					aria-invalid={errors.queue_renew_months}
					aria-describedby={errors.queue_renew_months
						? `queue_renew_months-error-${key}`
						: undefined}
				/>
			</label>
			{#if errors.queue_renew_months}
				<p class="error" role="alert" id="queue_renew_months-error-{key}">
					{m.queue_error_renew()}
				</p>
			{/if}
			<label class="checkbox">
				<input type="checkbox" name="queue_costs" checked={!!values.queue_costs} />
				{m.admin_landlord_queue_costs_label()}
			</label>
		</div>
	{/if}
	{#if errorFor(key)}<p class="error" role="alert">{errorFor(key)}</p>{/if}
{/snippet}

<svelte:head>
	<title>{m.admin_landlords_title()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_landlords_title()}</h1>
<p class="muted">{m.admin_landlords_intro()}</p>

{#if form && 'suggestionAdded' in form && form.suggestionAdded}
	<p role="status" class="success" data-answer>{m.admin_suggestion_added()}</p>
	{@render adapterNote(adapterFor(null))}
{:else if form && 'suggestionDeclined' in form && form.suggestionDeclined}
	<p role="status" class="success" data-answer>{m.admin_suggestion_declined()}</p>
{/if}

<!-- Suggestions from households -->
<section class="card" aria-labelledby="landlord-suggestions">
	<h2 id="landlord-suggestions">{m.admin_suggestions_title()}</h2>
	{#if data.suggestions.length === 0}
		<p class="muted">{m.admin_suggestions_empty()}</p>
	{:else}
		<ul class="entries">
			{#each data.suggestions as suggestion (suggestion.id)}
				{@const key = `suggestion-${suggestion.id}`}
				<li>
					<h3>{suggestion.name}</h3>
					<p class="muted small">
						{m.admin_suggestion_meta({
							household: suggestion.household,
							date: adminDate(suggestion.created_at)
						})}
						{#if suggestion.website}
							·
							<a href={suggestion.website} target="_blank" rel="noopener noreferrer external">
								{suggestion.website.replace(/^https?:\/\//, '')}
							</a>
						{/if}
					</p>
					<form
						method="POST"
						action="?/addSuggestion"
						use:enhance={(input) => {
							const decline = input.action.search.includes('declineSuggestion');
							const submit = forms.submit(key);
							return decline
								? confirmed(
										() => m.admin_suggestion_decline_confirm({ name: suggestion.name }),
										submit
									)(input)
								: submit(input);
						}}
					>
						<input type="hidden" name="suggestion" value={suggestion.id} />
						{@render fields(key, {
							name: suggestion.name,
							municipality: suggestion.municipality,
							website: suggestion.website ?? ''
						})}
						{#if data.landlords.length > 0}
							<label>
								{m.admin_suggestion_existing()}
								<select name="existing">
									<option value="">{m.admin_suggestion_existing_none()}</option>
									{#each data.landlords as landlord (landlord.id)}
										<option value={landlord.id}>{landlord.name} ({landlord.municipality})</option>
									{/each}
								</select>
							</label>
						{/if}
						<p class="muted small">{m.admin_landlord_add_issue_hint()}</p>
						<div class="actions">
							<button type="submit" disabled={forms.pending === key}>
								{m.admin_suggestion_add()}
							</button>
							<button
								type="submit"
								class="secondary"
								formaction="?/declineSuggestion"
								formnovalidate
								disabled={forms.pending === key}
							>
								{m.admin_suggestion_decline()}
							</button>
						</div>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<!-- The catalog -->
<section class="card" aria-labelledby="landlord-catalog">
	<h2 id="landlord-catalog">{m.admin_catalog_title()}</h2>
	<details class="add" bind:open={adding}>
		<summary>{m.admin_landlord_add_title()}</summary>
		<form method="POST" action="?/save" use:enhance={forms.submit('new', { reset: true })}>
			{@render fields('new', {
				name: '',
				municipality: '',
				website: '',
				vacancy_url: '',
				queue: 'unknown',
				queue_url: '',
				queue_renew_months: '',
				queue_costs: ''
			})}
			<p class="muted small">{m.admin_landlord_add_hint()} {m.admin_landlord_add_issue_hint()}</p>
			<button type="submit" disabled={forms.pending === 'new'}>{m.admin_landlord_add()}</button>
			{#if form && 'saved' in form && form.saved && form.key === 'new'}
				<p role="status" class="success">{m.admin_landlord_saved({ name: form.saved })}</p>
				{@render adapterNote(adapterFor('new'))}
			{/if}
		</form>
	</details>
	{#if data.landlords.length === 0}
		<p class="muted">{m.admin_catalog_empty()}</p>
	{:else}
		<label class="filter">
			<span>{m.admin_catalog_filter()}</span>
			<input
				type="search"
				bind:value={query}
				oninput={() => (removedAt = null)}
				autocomplete="off"
				spellcheck="false"
			/>
		</label>
		<p class="muted small" role="status">
			{m.admin_catalog_count({ shown: shown.length, total: data.landlords.length })}
		</p>
		<ul class="entries">
			{#each shown as landlord, index (landlord.id)}
				{@const used = data.usage[landlord.id] ?? 0}
				{@const page = landlord.vacancy_url ? data.vacancyPages[landlord.id] : undefined}
				{@const answered = form && 'key' in form && form.key === landlord.id}
				{#if index === removedAt}{@render removedNote()}{/if}
				<li id="landlord-{landlord.id}">
					<details
						bind:open={
							() => unfolded.has(landlord.id),
							(open) => {
								if (!open) return void unfolded.delete(landlord.id);
								unfolded.add(landlord.id);
								opened.add(landlord.id);
							}
						}
					>
						<summary onclick={() => opened.add(landlord.id)}>
							<span class="entry-title">
								<strong>{landlord.name}</strong>
								<span class="muted small">
									{landlord.municipality} · {m.admin_landlord_used({ count: used })} ·
									{queueText[queueAnswer(landlord)]()}
								</span>
							</span>
							<span class="stamp" class:good={isFetched(landlord)}>
								{fetchText(landlord)}
							</span>
						</summary>
						{#if answered || opened.has(landlord.id)}
							<form method="POST" action="?/save" use:enhance={forms.submit(`save-${landlord.id}`)}>
								<input type="hidden" name="id" value={landlord.id} />
								{@render fields(landlord.id, {
									name: landlord.name,
									municipality: landlord.municipality,
									website: landlord.website ?? '',
									vacancy_url: landlord.vacancy_url ?? '',
									queue: queueAnswer(landlord),
									queue_url: landlord.queue_url ?? '',
									queue_renew_months: landlord.queue_renew_months?.toString() ?? '',
									queue_costs: landlord.queue_costs ? 'on' : ''
								})}
								{#if page}
									<p class="muted small">
										{page.changes > 0 && page.last_change_at
											? m.admin_vacancy_page_changes({
													count: page.changes,
													date: adminDate(page.last_change_at)
												})
											: m.admin_vacancy_page_quiet()}
										{m.admin_vacancy_page_checked({ date: adminDate(page.checked_at) })}
										<a
											href={landlord.vacancy_url}
											target="_blank"
											rel="noopener noreferrer external"
										>
											{m.admin_vacancy_page_open()}
										</a>
									</p>
								{/if}
								<p class="muted small">
									{m.admin_landlord_id({ id: landlord.id })}
									{#if landlord.boio_slug}
										·
										<a
											href={boioUrl(landlord.boio_slug)}
											target="_blank"
											rel="noopener noreferrer external"
										>
											{m.admin_landlord_boio()}
										</a>
									{/if}
								</p>
								<div class="actions">
									<button
										type="submit"
										class="secondary"
										disabled={forms.pending === `save-${landlord.id}`}
									>
										{m.area_save()}
									</button>
								</div>
							</form>
							{#if form && 'saved' in form && form.saved && form.key === landlord.id}
								<p role="status" class="success">{m.admin_landlord_saved({ name: form.saved })}</p>
							{/if}
							{#if !isFetched(landlord)}
								<form
									method="POST"
									action="?/requestAdapter"
									use:enhance={forms.submit(`adapter-${landlord.id}`)}
									class="inline"
								>
									<input type="hidden" name="id" value={landlord.id} />
									<p class="muted small">{m.admin_adapter_request_hint()}</p>
									<button
										type="submit"
										class="secondary"
										disabled={forms.pending === `adapter-${landlord.id}`}
									>
										{m.admin_adapter_request()}
									</button>
									{@render adapterNote(adapterFor(landlord.id))}
								</form>
							{/if}
							<form
								method="POST"
								action="?/remove"
								use:enhance={confirmed(
									() => m.admin_landlord_remove_confirm({ name: landlord.name }),
									(input) => {
										removedAt = index;
										return forms.submit(`remove-${landlord.id}`)(input);
									}
								)}
								class="inline"
							>
								<input type="hidden" name="id" value={landlord.id} />
								<input type="hidden" name="name" value={landlord.name} />
								{#if used > 0}
									<p class="muted small">{m.admin_landlord_remove_note({ count: used })}</p>
								{/if}
								<button
									type="submit"
									class="danger"
									disabled={forms.pending === `remove-${landlord.id}`}
								>
									{m.admin_landlord_remove()}
								</button>
							</form>
						{/if}
					</details>
				</li>
			{/each}
			{#if removedAt !== null && removedAt >= shown.length}{@render removedNote()}{/if}
		</ul>
	{/if}
</section>

<style>
	.queue-more {
		display: grid;
		gap: 0.5rem;
	}

	form:has(:global(.queue-answer option:checked:not([value='yes']))) .queue-more {
		display: none;
	}

	.filter {
		display: grid;
		gap: 0.25rem;
		max-width: 24rem;
	}

	h3 {
		margin: 1rem 0 0.25rem;
	}

	.entries {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.entries > li {
		border-top: 1px solid var(--color-border);
		padding: 0.75rem 0;
	}

	.entries > li > h3 {
		margin-top: 0;
	}

	summary {
		cursor: pointer;
		flex-wrap: wrap;
	}

	/* With large text it takes two lines rather than widen the page. */
	summary .stamp {
		max-width: 100%;
		white-space: normal;
	}

	.entry-title {
		flex: 1 1 10rem;
		display: grid;
		min-width: 0;
	}

	.entry-title .small {
		text-transform: none;
		letter-spacing: 0;
		font-weight: 400;
	}

	details {
		min-width: 0;
	}

	details form {
		margin-top: 0.5rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>
