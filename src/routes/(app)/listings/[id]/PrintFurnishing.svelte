<script lang="ts">
	// The furniture plan on paper for the day of the move (spec 7.21, 7.19), on the furniture
	// page and in the moving plan. The browser downloads the PDF itself, as an app on an
	// iPhone's home screen does not reliably save a file the page has made. The server
	// leaves a cookie that says how it went.
	import { onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { PRINT_COOKIE, printOutcome } from '#lib/plan-print.ts';

	let {
		listingId,
		signs,
		unsaved = false,
		saved
	}: {
		listingId: string;
		/** The home has rooms, and so doors to put a sign on. */
		signs: boolean;
		/** A move has not reached the server, and so is not in the PDF. */
		unsaved?: boolean;
		/** Waits for the moves on their way to the server; false when they did not arrive. */
		saved?: () => true | Promise<boolean>;
	} = $props();

	/** As long as a slow landlord's site and several drawings may take. */
	const PATIENCE_MS = 60_000;
	const LOOK_MS = 250;

	const address = $derived(resolve('/(app)/listings/[id]/furniture/print.pdf', { id: listingId }));

	let phase = $state<'idle' | 'busy' | 'done' | 'failed' | 'offline'>('idle');
	let timer: ReturnType<typeof setInterval> | undefined;
	let left = false;

	onDestroy(() => {
		left = true;
		clearInterval(timer);
	});

	/** Asks for the PDF under a name of its own, and looks for the answer to that. */
	function follow(link: HTMLAnchorElement) {
		const ask = crypto.randomUUID();
		const url = new URL(link.href);
		url.searchParams.set('ask', ask);
		link.href = url.href;
		const until = Date.now() + PATIENCE_MS;
		clearInterval(timer);
		timer = setInterval(() => {
			const outcome = printOutcome(document.cookie, ask);
			if (!outcome && Date.now() < until) return;
			clearInterval(timer);
			document.cookie = `${PRINT_COOKIE}=; path=/; max-age=0`;
			phase = outcome ?? 'failed';
		}, LOOK_MS);
	}

	async function download(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
		const link = event.currentTarget;
		// Asked for again while the first is being made, or without a connection.
		if (phase === 'busy' || !navigator.onLine) {
			event.preventDefault();
			if (phase !== 'busy') phase = 'offline';
			return;
		}
		phase = 'busy';
		const arrived = saved?.() ?? true;
		if (arrived === true || unsaved) return follow(link);
		event.preventDefault();
		// What did not arrive is said below; a new press prints without it.
		if (!(await arrived)) phase = 'idle';
		else if (!left) {
			phase = 'idle';
			link.click();
		}
	}
</script>

<svelte:window
	ononline={() => {
		if (phase === 'offline') phase = 'idle';
	}}
/>

<div class="print">
	<div class="links">
		<a
			class="button secondary"
			href={address}
			download
			aria-disabled={phase === 'busy'}
			onclick={download}
		>
			{m.print_furnishing()}
		</a>
		{#if signs}
			<a
				class="tap"
				href="{address}?signs"
				download
				aria-disabled={phase === 'busy'}
				onclick={download}
			>
				{m.print_signs()}
			</a>
		{/if}
	</div>
	<p class="small" class:silent={phase !== 'busy' && phase !== 'done'} role="status">
		{#if phase === 'busy'}{m.print_busy()}{:else if phase === 'done'}{m.print_done()}{/if}
	</p>
	{#if phase === 'failed'}<p class="error small" role="alert">{m.print_failed()}</p>{/if}
	{#if phase === 'offline'}<p class="error small" role="alert">{m.print_offline()}</p>{/if}
	{#if unsaved}<p class="error small" role="alert">{m.print_unsaved()}</p>{/if}
	<p class="muted small">{signs ? m.print_hint_signs() : m.print_hint()}</p>
</div>

<style>
	.print {
		display: grid;
		/* Large text wraps instead of making the column wider than the card. */
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.25rem;
	}

	.links a {
		max-width: 100%;
	}

	.links .button {
		padding-inline: min(1.1rem, 5vw);
	}

	.links .tap {
		padding-block: 0.75rem;
	}

	[aria-disabled='true'] {
		opacity: 0.6;
		cursor: default;
	}

	p {
		margin: 0;
		max-width: 38rem;
	}

	/* Always in the page for screen readers, without a gap while it is empty. */
	.silent {
		margin-top: -0.5rem;
	}
</style>
