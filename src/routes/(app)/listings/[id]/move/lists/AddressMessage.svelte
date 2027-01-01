<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import {
		addressMessageKey,
		keepAddressMessage,
		MAX_ADDRESS,
		parseAddressMessage,
		withAddress
	} from '#lib/address-message.ts';
	import { copyText } from '#lib/copy.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Language } from '#lib/supabase/database.types.ts';
	import { addressMessage } from './words.ts';

	/**
	 * The new address to send to friends and family (issue #395). The member changes
	 * the text and sends it: the app sends nothing, and keeps the text only on this device.
	 */
	let {
		address,
		moveIn,
		moved,
		several,
		userId,
		listingId
	}: {
		/** As the household has written it, else as the ad says it. */
		address: string;
		moveIn: string;
		moved: boolean;
		several: boolean;
		userId: string;
		listingId: string;
	} = $props();

	const LANGUAGES: { value: Language; label: string }[] = [
		{ value: 'sv', label: 'Svenska' },
		{ value: 'en', label: 'English' }
	];
	let language = $state<Language>(getLocale());
	/** One text per language, so that a change survives a look at the other. */
	const made = (at: string) => ({
		sv: addressMessage({ address: at, moveIn, several, moved }, 'sv'),
		en: addressMessage({ address: at, moveIn, several, moved }, 'en')
	});
	/** The address in the texts; the field may hold one that is not done yet. */
	let current = $state(untrack(() => address));
	let typed = $state(untrack(() => address));
	let problem = $state<string | null>(null);
	let start = untrack(() => made(address));
	const texts = $state<Record<Language, string>>({ ...start });
	const key = untrack(() => addressMessageKey(userId, listingId));
	let copied = $state<boolean | null>(null);
	let canShare = $state(false);
	let fold = $state<HTMLDetailsElement>();
	let field = $state<HTMLTextAreaElement>();

	onMount(() => {
		canShare = 'share' in navigator;
		try {
			Object.assign(texts, parseAddressMessage(localStorage.getItem(key), current, Date.now()));
		} catch {
			// Without storage the text is as it was made.
		}
	});

	function keep() {
		copied = null;
		try {
			const kept = keepAddressMessage(texts, start, current, Date.now());
			if (kept) localStorage.setItem(key, kept);
			else localStorage.removeItem(key);
		} catch {
			// Without storage the text lasts as long as the page.
		}
	}

	/** Another address: in the texts too, also where the member has changed them. */
	function readdress() {
		const next = typed.trim().replace(/\s+/g, ' ');
		if (next === current) return;
		const begun = made(next);
		for (const language of ['sv', 'en'] as const)
			texts[language] =
				texts[language] === start[language]
					? begun[language]
					: withAddress(
							texts[language],
							current || noAddress(language),
							next || noAddress(language)
						);
		start = begun;
		current = next;
		keep();
	}

	const noAddress = (locale: Language) => m.lists_message_no_address({}, { locale });

	/** Nobody can use a message that lacks the address. */
	function lacksAddress(): boolean {
		if (!texts[language].includes(noAddress(language))) return false;
		problem = m.lists_address_missing();
		document.getElementById('new-address')?.focus();
		return true;
	}

	async function copy() {
		if (lacksAddress()) return;
		copied = await copyText(texts[language]);
		if (copied) setTimeout(() => (copied &&= null), 2500);
		else field?.select();
	}

	async function send() {
		if (lacksAddress()) return;
		try {
			await navigator.share({ text: texts[language] });
		} catch (cause) {
			// Closed without sending, or a menu already open: nothing went wrong.
			const why = cause instanceof Error ? cause.name : '';
			if (why !== 'AbortError' && why !== 'InvalidStateError') await copy();
		}
	}

	/** Opens the message, from the row about friends and family. */
	export async function show() {
		if (!fold) return;
		fold.open = true;
		await tick();
		fold.scrollIntoView({ block: 'start', behavior: 'instant' });
		fold.querySelector('summary')?.focus({ preventScroll: true });
	}
</script>

<!-- Opened from a row at once, so that its place holds. -->
<details class="message" bind:this={fold} data-instant>
	<summary>{m.lists_message_title()}</summary>
	<form
		class="address"
		method="POST"
		action="?/address"
		novalidate
		use:enhance={() =>
			({ result }) => {
				if (result.type === 'success') {
					problem = null;
					return;
				}
				const why = result.type === 'failure' ? result.data?.addressProblem : null;
				problem =
					why === 'personnummer'
						? m.move_error_personnummer()
						: why === 'invalid'
							? m.lists_error_long({ max: MAX_ADDRESS })
							: m.autosave_failed();
			}}
	>
		<label for="new-address">{m.lists_address()}</label>
		<input
			id="new-address"
			name="address"
			type="text"
			autocomplete="off"
			enterkeyhint="done"
			bind:value={typed}
			aria-invalid={problem ? 'true' : undefined}
			aria-describedby={problem ? 'new-address-error new-address-hint' : 'new-address-hint'}
			onchange={(event) => {
				readdress();
				event.currentTarget.form?.requestSubmit();
			}}
		/>
		{#if problem}<p class="field-error" role="alert" id="new-address-error">{problem}</p>{/if}
		<p class="muted small" id="new-address-hint">
			{several ? m.lists_address_hint() : m.lists_address_hint_one()}
		</p>
	</form>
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
		bind:this={field}
		bind:value={texts[language]}
		oninput={keep}></textarea>
	<p class="muted small" id="address-message-hint">{m.lists_message_hint()}</p>
	{#if copied === false}<p class="error small" role="alert">{m.lists_copy_failed()}</p>{/if}
	<div class="send">
		{#if canShare}
			<button type="button" class="secondary" onclick={send}>{m.lists_message_send()}</button>
		{/if}
		<button type="button" class="secondary" onclick={copy}>
			{copied ? m.lists_message_copied_short() : m.lists_message_copy()}
		</button>
	</div>
	<!-- Said aloud: the button's new label alone is not announced. -->
	<p class="visually-hidden" role="status">{copied ? m.lists_message_copied() : ''}</p>
</details>

<style>
	.message {
		max-width: 36rem;
		margin-top: 0.5rem;
		scroll-margin-top: 4.5rem;
	}

	summary {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}

	.address {
		display: grid;
		gap: 0.3rem;
		margin: 0.25rem 0 0.9rem;
	}

	.address p {
		margin: 0;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding: 0.25rem 0 0.9rem;
	}

	.send {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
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
