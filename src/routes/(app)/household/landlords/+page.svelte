<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The form whose request is running: its button is disabled until the answer comes back. */
	let pending = $state<string | null>(null);

	function submitting(key: string): SubmitFunction {
		return () => {
			pending = key;
			return async ({ update }) => {
				await update();
				pending = null;
			};
		};
	}

	const suggestValues = $derived(
		form && 'suggestValues' in form && form.suggestValues ? form.suggestValues : null
	);
	const suggestErrors = $derived(
		form && 'suggestErrors' in form && form.suggestErrors ? form.suggestErrors : {}
	);
</script>

<svelte:head>
	<title>{m.household_nav_landlords()} · {m.household_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.household_nav_landlords()}</h1>
<p class="intro">{m.landlord_suggest_intro()}</p>

<section class="card" aria-labelledby="suggest-title">
	<h2 id="suggest-title">{m.landlord_suggest_title()}</h2>
	<form method="POST" action="?/suggestLandlord" use:enhance={submitting('suggest')}>
		<label>
			{m.landlord_name_label()}
			<input
				name="name"
				value={suggestValues?.name ?? ''}
				maxlength="100"
				required
				aria-invalid={suggestErrors.name}
			/>
		</label>
		{#if suggestErrors.name}<p class="error" role="alert">{m.landlord_error_name()}</p>{/if}
		<label>
			{m.landlord_municipality_label()}
			<input
				name="municipality"
				value={suggestValues?.municipality ?? ''}
				maxlength="100"
				required
				aria-invalid={suggestErrors.municipality}
			/>
		</label>
		{#if suggestErrors.municipality}
			<p class="error" role="alert">{m.landlord_error_municipality()}</p>
		{/if}
		<label>
			{m.landlord_website_label()}
			<input
				name="website"
				value={suggestValues?.website ?? ''}
				inputmode="url"
				autocapitalize="off"
				spellcheck="false"
				placeholder="example.se"
				aria-invalid={suggestErrors.website}
			/>
		</label>
		{#if suggestErrors.website}
			<p class="error" role="alert">{m.landlord_error_website()}</p>
		{/if}
		{#if form && 'suggestError' in form && form.suggestError}
			<p class="error" role="alert">{form.suggestError}</p>
		{/if}
		<button type="submit" class="secondary" disabled={pending === 'suggest'}>
			{m.landlord_suggest_send()}
		</button>
		{#if form && 'suggested' in form && form.suggested}
			<p role="status" class="success">{m.landlord_suggested()}</p>
		{/if}
	</form>

	{#if data.suggestions.length > 0}
		<h3 class="suggestions-title">{m.landlord_suggestions_title()}</h3>
		<ul class="suggestions">
			{#each data.suggestions as suggestion (suggestion.id)}
				<li>
					<span>
						<strong>{suggestion.name}</strong>
						<span class="muted small">· {suggestion.municipality}</span>
					</span>
					{#if suggestion.status === 'pending'}
						<span class="stamp status">{m.landlord_status_pending()}</span>
						<form
							method="POST"
							action="?/withdrawSuggestion"
							use:enhance={submitting(`withdraw-${suggestion.id}`)}
							class="inline"
						>
							<input type="hidden" name="id" value={suggestion.id} />
							<button
								type="submit"
								class="link"
								disabled={pending === `withdraw-${suggestion.id}`}
								aria-label={m.landlord_withdraw_named({ name: suggestion.name })}
							>
								{m.landlord_withdraw()}
							</button>
						</form>
					{:else if suggestion.status === 'added'}
						<span class="stamp good">{m.landlord_status_added()}</span>
					{:else}
						<span class="stamp">{m.landlord_status_declined()}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.intro {
		margin: 0 0 1rem;
		max-width: 40rem;
	}

	.suggestions-title {
		margin-top: 1rem;
	}

	.suggestions {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.suggestions li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
		padding: 0.35rem 0;
		border-bottom: 1px dashed var(--color-border);
	}

	.suggestions li > span:first-child {
		flex: 1 1 12rem;
	}
</style>
