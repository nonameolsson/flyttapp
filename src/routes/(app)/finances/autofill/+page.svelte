<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { isAppleMobile } from '#lib/device.ts';
	import '#lib/finance/finance.css';
	import { formatShortDay } from '#lib/listings/labels.ts';
	import { confirmed, kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	// Setting up the iPhone shortcut that fills in a landlord's own form (spec 7.20).
	let { data, form }: PageProps = $props();

	/** Null until the browser has said what it is, so that the note does not flash. */
	let iphone = $state<boolean | null>(null);
	onMount(() => (iphone = isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)));

	let newKey = $derived(form && 'newKey' in form ? form.newKey : null);
	let copied = $state(false);
	let uncopied = $state(false);
	let keyField = $state<HTMLInputElement>();
	let copyButton = $state<HTMLButtonElement>();
	let makeButton = $state<HTMLButtonElement>();

	/** Read out: the key comes and goes without a new page. */
	let said = $derived(
		copied
			? m.autofill_key_copied()
			: newKey
				? m.autofill_key_ready()
				: form && 'keyOff' in form
					? m.autofill_key_is_off()
					: ''
	);

	async function copy() {
		if (!newKey) return;
		try {
			await navigator.clipboard.writeText(newKey);
			copied = true;
			uncopied = false;
		} catch {
			keyField?.select();
			uncopied = true;
		}
	}

	const missingLabel = {
		first_name: m.finances_first_name,
		last_name: m.finances_last_name,
		home_address: m.finances_home_address,
		home_postal_code: m.finances_home_postal_code,
		home_city: m.finances_home_city,
		employer: m.finances_employer,
		monthly_income: m.finances_income
	};
	let missingHref = $derived(
		`${resolve('/(app)/finances')}#f-${data.missing[0]}-${data.profile.id}`
	);

	/** The pressed button is gone after a save: go on from the one that comes next. */
	async function goOn() {
		await tick();
		(copyButton ?? makeButton)?.focus();
	}

	const send = kept({
		after: (type) => {
			copied = false;
			uncopied = false;
			if (type === 'success') void goOn();
		}
	});
	const sendAnyway = confirmed(() => m.autofill_key_unread_confirm(), send);
</script>

<svelte:head>
	<title>{m.autofill_title()} · {m.finances_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.autofill_title()}</h1>
<p class="lede">{m.autofill_lede()}</p>
{#if iphone === false}<p class="warning">{m.autofill_only_iphone()}</p>{/if}

{#if data.missing.length > 0 || data.phoneMissing}
	<section class="card" aria-labelledby="missing-title">
		<h2 id="missing-title">{m.autofill_missing_title()}</h2>
		<p class="muted small">{m.autofill_missing_text()}</p>
		{#if data.missing.length > 0}
			<p>
				{data.missing.map((name) => missingLabel[name]()).join(', ')}.
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, plus the field -->
				<a href={missingHref}>{m.autofill_missing_link()}</a>
			</p>
		{/if}
		{#if data.phoneMissing}
			<p>
				{m.autofill_missing_phone()}.
				<a href={resolve('/(app)/settings/account')}>{m.autofill_missing_phone_link()}</a>
			</p>
		{/if}
	</section>
{/if}

<ol class="setup">
	<li class="card">
		<h2>{m.autofill_step_key()}</h2>
		<p>{m.autofill_step_key_text()}</p>
		{#if newKey}
			<div class="key">
				<label for="autofill-key">{m.autofill_key_label()}</label>
				<input id="autofill-key" class="url" bind:this={keyField} value={newKey} readonly />
				<button type="button" bind:this={copyButton} onclick={copy}>
					{copied ? m.autofill_key_copied() : m.autofill_key_copy()}
				</button>
			</div>
			{#if uncopied}<p class="error small" role="alert">{m.share_copy_failed()}</p>{/if}
		{:else if data.key}
			<p class="muted small">
				{m.autofill_key_made({ date: formatShortDay(data.key.created_at) })} ·
				{data.key.last_used_at
					? m.autofill_key_used({ date: formatShortDay(data.key.last_used_at) })
					: m.autofill_key_unused()}
			</p>
		{:else if form && 'keyOff' in form}
			<p class="success">{m.autofill_key_is_off()}</p>
		{/if}
		{#if data.keyUnread && !newKey}<p class="warning">{m.autofill_key_unread()}</p>{/if}
		<p class="visually-hidden" role="status">{said}</p>
		{#if form && 'keyFailed' in form}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		<div class="actions">
			{#if data.key}
				{#if !newKey}
					<form
						method="POST"
						action="?/key"
						use:enhance={confirmed(() => m.autofill_key_new_confirm(), send)}
					>
						<button type="submit" class="secondary">{m.autofill_key_new()}</button>
					</form>
				{/if}
				<form
					method="POST"
					action="?/off"
					use:enhance={confirmed(() => m.autofill_key_off_confirm(), send)}
				>
					<button type="submit" class="link tap">{m.autofill_key_off()}</button>
				</form>
			{:else}
				<form
					method="POST"
					action="?/key"
					use:enhance={(input) => (data.keyUnread ? sendAnyway : send)(input)}
				>
					<button type="submit" bind:this={makeButton}>{m.autofill_key_make()}</button>
				</form>
			{/if}
		</div>
	</li>
	<li class="card">
		<h2>{m.autofill_step_add()}</h2>
		<p>{m.autofill_step_add_text()}</p>
		{#if data.shortcut}
			<p>
				<!-- A file for the Shortcuts app, not a page. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					class="button"
					class:secondary={!newKey}
					href={data.shortcut}
					download="Flyttapp.shortcut"
				>
					{m.autofill_get()}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</p>
		{:else}
			<p class="muted small">{m.autofill_none()}</p>
		{/if}
	</li>
	<li class="card">
		<h2>{m.autofill_step_allow()}</h2>
		<p>{m.autofill_step_allow_text()}</p>
	</li>
	<li class="card">
		<h2>{m.autofill_step_use()}</h2>
		<p>{m.autofill_step_use_text()}</p>
		<p class="muted small">{m.autofill_step_use_again()}</p>
	</li>
</ol>

<section class="card" aria-labelledby="privacy-title">
	<h2 id="privacy-title">{m.autofill_privacy_title()}</h2>
	<ul>
		<li>{m.autofill_privacy_filled()}</li>
		<li>{m.autofill_privacy_never()}</li>
		<li>{m.autofill_privacy_ai()}</li>
	</ul>
</section>

<style>
	.setup {
		list-style: none;
		counter-reset: step;
		margin: 0;
		padding: 0;
	}

	.setup > li {
		counter-increment: step;
	}

	.setup h2::before {
		content: counter(step) '. ';
	}

	.card > p,
	.card ul,
	.key {
		margin: 0 0 0.6rem;
	}

	.key {
		display: grid;
		gap: 0.4rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	/* Room for the thumb's height of the link below the button. */
	.key ~ .actions {
		margin-top: 1rem;
	}
</style>
