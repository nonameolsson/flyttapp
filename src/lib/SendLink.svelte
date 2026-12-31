<script lang="ts">
	// Sends a share link on: the phone's share menu where there is one, and a copy.
	import { onMount, tick } from 'svelte';
	import { copyText } from '#lib/copy.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		url,
		name,
		describedby,
		main = false
	}: {
		url: string;
		/** What the link is called in the share menu. */
		name: string;
		/** The heading that says which link the buttons are about. */
		describedby: string;
		/** Sending it is what to do next. */
		main?: boolean;
	} = $props();

	const id = $props.id();
	let canShare = $state(false);
	onMount(() => (canShare = 'share' in navigator));

	let copied = $state(false);
	/** It could not be copied: the address is shown to be copied by hand. */
	let uncopied = $state(false);
	let field = $state<HTMLInputElement>();

	async function copy() {
		uncopied = false;
		if (await copyText(url)) {
			copied = true;
			setTimeout(() => (copied = false), 2500);
			return;
		}
		uncopied = true;
		await tick();
		field?.select();
	}

	async function share() {
		try {
			await navigator.share({ title: name, url });
		} catch (cause) {
			// Closed without sharing, or a menu already open: nothing went wrong.
			const why = cause instanceof Error ? cause.name : '';
			if (why !== 'AbortError' && why !== 'InvalidStateError') await copy();
		}
	}
</script>

<div class="send">
	{#if canShare}
		<button
			type="button"
			class={main ? undefined : 'secondary'}
			aria-describedby={describedby}
			onclick={share}
		>
			{m.shortlist_send()}
		</button>
	{/if}
	<button
		type="button"
		class={main && !canShare ? undefined : 'secondary'}
		aria-describedby={describedby}
		onclick={copy}
	>
		{copied ? m.summary_link_copied() : m.summary_link_copy()}
	</button>
</div>
<!-- Said aloud: the button's new label alone is not announced. -->
<p class="visually-hidden" role="status">{copied ? m.summary_link_copied() : ''}</p>
{#if uncopied}
	<label class="by-hand" for="{id}-url">
		<span class="error small" role="alert">{m.share_copy_failed()}</span>
		<input id="{id}-url" bind:this={field} value={url} readonly />
	</label>
{/if}

<style>
	.send {
		display: flex;
		flex: 1 1 100%;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.send button {
		flex: 1 1 8rem;
		max-width: 16rem;
	}

	.by-hand {
		flex: 1 1 100%;
	}

	.by-hand input {
		width: 100%;
	}
</style>
