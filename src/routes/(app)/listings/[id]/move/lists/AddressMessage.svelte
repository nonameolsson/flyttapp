<script lang="ts">
	import { untrack } from 'svelte';
	import { copyText } from '#lib/copy.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Language } from '#lib/supabase/database.types.ts';
	import { addressMessage } from './words.ts';

	/**
	 * The new address to send to friends and family (issue #395). The member changes
	 * the text, copies it and sends it: nothing of it is saved or sent by the app.
	 */
	let { address, moveIn, several }: { address: string | null; moveIn: string; several: boolean } =
		$props();

	const LANGUAGES: { value: Language; label: string }[] = [
		{ value: 'sv', label: 'Svenska' },
		{ value: 'en', label: 'English' }
	];
	let language = $state<Language>(getLocale());
	/** One text per language, so that a change survives a look at the other. */
	const texts = $state<Record<Language, string>>(
		untrack(() => ({
			sv: addressMessage({ address, moveIn, several }, 'sv'),
			en: addressMessage({ address, moveIn, several }, 'en')
		}))
	);
	let copied = $state<boolean | null>(null);
</script>

<details class="message">
	<summary>{m.lists_message_title()}</summary>
	<div class="chips" role="group" aria-label={m.lists_message_language()}>
		{#each LANGUAGES as { value, label } (value)}
			<button
				type="button"
				class="chip"
				lang={value}
				aria-pressed={language === value}
				onclick={() => {
					language = value;
					copied = null;
				}}
			>
				{label}
			</button>
		{/each}
	</div>
	<label for="address-message">{m.lists_message_text()}</label>
	<textarea
		id="address-message"
		rows="4"
		lang={language}
		aria-describedby="address-message-hint"
		bind:value={texts[language]}
		oninput={() => (copied = null)}></textarea>
	<p class="muted small" id="address-message-hint">{m.lists_message_hint()}</p>
	<button
		type="button"
		class="secondary"
		onclick={async () => (copied = await copyText(texts[language]))}
	>
		{m.lists_message_copy()}
	</button>
	<p class="small" role="status">
		{copied === null ? '' : copied ? m.lists_message_copied() : m.lists_copy_failed()}
	</p>
</details>

<style>
	.message {
		max-width: 36rem;
		margin-top: 0.5rem;
	}

	summary {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding: 0.25rem 0 0.9rem;
	}

	label {
		font-weight: 700;
	}

	textarea {
		width: 100%;
		margin-top: 0.3rem;
	}

	p {
		margin: 0.3rem 0 0.75rem;
	}
</style>
