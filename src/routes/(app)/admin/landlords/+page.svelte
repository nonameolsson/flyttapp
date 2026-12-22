<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { boioUrl, fetchText, isFetched, type LandlordErrors } from '#lib/landlords.ts';
	import type { AdapterRequest } from '#lib/server/adapter-issue.ts';
	import { confirmed } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const formatDate = (iso: string) =>
		new Date(iso).toLocaleDateString(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');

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

	/** Forms opened so far. A closed one is not on the page at all: with
	 * about 200 landlords they made the page slow to open. */
	const opened = new SvelteSet<string>();

	type Fields = { name: string; municipality: string; website: string; vacancy_url?: string };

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
			<input name="name" value={values.name} maxlength="100" required aria-invalid={errors.name} />
		</label>
		<label>
			{m.landlord_municipality_label()}
			<input
				name="municipality"
				value={values.municipality}
				maxlength="100"
				required
				aria-invalid={errors.municipality}
			/>
		</label>
	</div>
	{#if errors.name}<p class="error" role="alert">{m.landlord_error_name()}</p>{/if}
	{#if errors.municipality}<p class="error" role="alert">{m.landlord_error_municipality()}</p>{/if}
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
		/>
	</label>
	{#if errors.website}<p class="error" role="alert">{m.landlord_error_website()}</p>{/if}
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
				aria-describedby="vacancy-hint-{key}"
			/>
		</label>
		<p class="muted small" id="vacancy-hint-{key}">{m.admin_landlord_vacancy_hint()}</p>
		{#if errors.vacancy_url}<p class="error" role="alert">{m.landlord_error_website()}</p>{/if}
	{/if}
	{#if errorFor(key)}<p class="error" role="alert">{errorFor(key)}</p>{/if}
{/snippet}

<svelte:head>
	<title>{m.admin_landlords_title()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_landlords_title()}</h1>
<p class="muted">{m.admin_landlords_intro()}</p>

{#if form && 'suggestionAdded' in form && form.suggestionAdded}
	<p role="status" class="success">{m.admin_suggestion_added()}</p>
	{@render adapterNote(adapterFor(null))}
{:else if form && 'suggestionDeclined' in form && form.suggestionDeclined}
	<p role="status" class="success">{m.admin_suggestion_declined()}</p>
{:else if form && 'removed' in form && form.removed}
	<p role="status" class="success">{m.admin_landlord_removed({ name: form.removed })}</p>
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
							date: formatDate(suggestion.created_at)
						})}
						{#if suggestion.website}
							·
							<a href={suggestion.website} target="_blank" rel="noopener noreferrer external">
								{suggestion.website.replace(/^https?:\/\//, '')}
							</a>
						{/if}
					</p>
					<form method="POST" action="?/addSuggestion" use:enhance={submitting(key)}>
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
						<div class="actions">
							<button type="submit" disabled={pending === key}>{m.admin_suggestion_add()}</button>
							<button
								type="submit"
								class="secondary"
								formaction="?/declineSuggestion"
								formnovalidate
								disabled={pending === key}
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
	{#if data.landlords.length === 0}
		<p class="muted">{m.admin_catalog_empty()}</p>
	{:else}
		<label class="filter">
			<span>{m.admin_catalog_filter()}</span>
			<input type="search" bind:value={query} autocomplete="off" spellcheck="false" />
		</label>
		<p class="muted small" role="status">
			{m.admin_catalog_count({ shown: shown.length, total: data.landlords.length })}
		</p>
		<ul class="entries">
			{#each shown as landlord (landlord.id)}
				{@const used = data.usage[landlord.id] ?? 0}
				{@const page = landlord.vacancy_url ? data.vacancyPages[landlord.id] : undefined}
				{@const answered = form && 'key' in form && form.key === landlord.id}
				<li id="landlord-{landlord.id}">
					<details open={answered || undefined}>
						<summary onclick={() => opened.add(landlord.id)}>
							<span class="entry-title">
								<strong>{landlord.name}</strong>
								<span class="muted small">
									{landlord.municipality} · {m.admin_landlord_used({ count: used })}
								</span>
							</span>
							<span class="stamp" class:good={isFetched(landlord)}>
								{fetchText(landlord)}
							</span>
						</summary>
						{#if answered || opened.has(landlord.id)}
							<form method="POST" action="?/save" use:enhance={submitting(`save-${landlord.id}`)}>
								<input type="hidden" name="id" value={landlord.id} />
								{@render fields(landlord.id, {
									name: landlord.name,
									municipality: landlord.municipality,
									website: landlord.website ?? '',
									vacancy_url: landlord.vacancy_url ?? ''
								})}
								{#if page}
									<p class="muted small">
										{page.changes > 0 && page.last_change_at
											? m.admin_vacancy_page_changes({
													count: page.changes,
													date: formatDate(page.last_change_at)
												})
											: m.admin_vacancy_page_quiet()}
										{m.admin_vacancy_page_checked({ date: formatDate(page.checked_at) })}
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
										disabled={pending === `save-${landlord.id}`}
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
									use:enhance={submitting(`adapter-${landlord.id}`)}
									class="inline"
								>
									<input type="hidden" name="id" value={landlord.id} />
									<p class="muted small">{m.admin_adapter_request_hint()}</p>
									<button
										type="submit"
										class="secondary"
										disabled={pending === `adapter-${landlord.id}`}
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
									submitting(`remove-${landlord.id}`)
								)}
								class="inline"
							>
								<input type="hidden" name="id" value={landlord.id} />
								<input type="hidden" name="name" value={landlord.name} />
								{#if used > 0}
									<p class="muted small">{m.admin_landlord_remove_note({ count: used })}</p>
								{/if}
								<button type="submit" class="danger" disabled={pending === `remove-${landlord.id}`}>
									{m.admin_landlord_remove()}
								</button>
							</form>
						{/if}
					</details>
				</li>
			{/each}
		</ul>
	{/if}

	<hr class="perforation" />
	<h3>{m.admin_landlord_add_title()}</h3>
	<form method="POST" action="?/save" use:enhance={submitting('new')}>
		{@render fields('new', { name: '', municipality: '', website: '', vacancy_url: '' })}
		<p class="muted small">{m.admin_landlord_add_hint()}</p>
		<button type="submit" disabled={pending === 'new'}>{m.admin_landlord_add()}</button>
		{#if form && 'saved' in form && form.saved && form.key === 'new'}
			<p role="status" class="success">{m.admin_landlord_saved({ name: form.saved })}</p>
			{@render adapterNote(adapterFor('new'))}
		{/if}
	</form>
</section>

<style>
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
	}

	summary {
		flex-wrap: wrap;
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
