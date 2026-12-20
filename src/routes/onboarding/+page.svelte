<script lang="ts">
	import { enhance } from '$app/forms';
	import DeleteAccount from '#lib/account/DeleteAccount.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{m.onboarding_title()} · {m.app_name()}</title>
</svelte:head>

<main class="narrow door">
	<h1>{m.onboarding_title()}</h1>
	{#if data.leftNote}<p class="left-note" role="status">{data.leftNote}</p>{/if}
	<p>{m.onboarding_intro()}</p>
	<p>{m.onboarding_join_hint()}</p>
	<form method="POST" action="?/create" use:enhance>
		<label>
			{m.onboarding_name_label()}
			<input
				name="name"
				value={form && 'name' in form ? form.name : ''}
				placeholder={m.onboarding_name_placeholder()}
				maxlength="100"
				required
			/>
		</label>
		{#if form && 'error' in form}<p class="error" role="alert">{form.error}</p>{/if}
		<button type="submit">{m.onboarding_create()}</button>
	</form>
	<form method="POST" action="/logout">
		<button type="submit" class="link">{m.nav_sign_out()}</button>
	</form>
	<DeleteAccount
		action="?/deleteAccount"
		error={form && 'deleteError' in form ? form.deleteError : null}
	/>
</main>

<style>
	/* Why the person is here again: a plain slip, not a warning. */
	.left-note {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-text);
		padding: 0.55rem 0.75rem;
		border-radius: var(--radius);
	}
</style>
