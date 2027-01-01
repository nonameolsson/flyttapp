<script lang="ts">
	// The furniture plan on paper for the day of the move (spec 7.21, 7.19), on the furniture
	// page and in the moving plan. The browser downloads the PDF itself, as an app on an
	// iPhone's home screen does not reliably save a file the page has made. The server
	// leaves a cookie that says how it went.
	import { onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { PRINT_COOKIE, printOutcome, type PrintOutcome } from '#lib/plan-print.ts';

	let {
		listingId,
		signs,
		unplaced,
		inMovePlan = false,
		unsaved = false,
		saved
	}: {
		listingId: string;
		/** The home has rooms, and so doors to put a sign on. */
		signs: boolean;
		/** How many pieces stand on no drawing. */
		unplaced: number;
		/** In the moving plan: the furniture is then placed on another page. */
		inMovePlan?: boolean;
		/** A move has not reached the server, and so is not in the PDF. */
		unsaved?: boolean;
		/** Waits for the moves on their way to the server; false when they did not arrive. */
		saved?: () => true | Promise<boolean>;
	} = $props();

	/** As long as a slow landlord's site and several drawings may take. */
	const PATIENCE_MS = 60_000;
	const LOOK_MS = 250;

	const address = $derived(resolve('/(app)/listings/[id]/furniture/print.pdf', { id: listingId }));

	const furnitureUrl = $derived(resolve('/(app)/listings/[id]/furniture', { id: listingId }));
	const moveUrl = $derived(resolve('/(app)/listings/[id]/move', { id: listingId }));

	let phase = $state<'idle' | 'busy' | 'offline' | PrintOutcome>('idle');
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
	<!-- How it goes takes the hint's place, so that nothing below moves. -->
	<div class="said">
		<p class="muted small" class:gone={phase !== 'idle'}>
			{signs ? m.print_hint_signs() : m.print_hint()}
		</p>
		<p class="small" role="status">
			{#if phase === 'busy'}{m.print_busy()}{:else if phase === 'done'}{m.print_done()}{/if}
		</p>
		<p class="error small" role="alert">
			{#if phase === 'failed'}{m.print_failed()}
			{:else if phase === 'drawing'}{m.print_failed_drawing()}
			{:else if phase === 'offline'}{m.print_offline()}
			{:else if phase === 'signed_out'}
				{m.print_signed_out()}
				<!-- This page itself, which leads to signing in and back. -->
				<a class="tap" href={inMovePlan ? moveUrl : furnitureUrl} data-sveltekit-reload>
					{m.print_sign_in()}
				</a>
			{/if}
		</p>
	</div>
	{#if unsaved}<p class="error small" role="alert">{m.print_unsaved()}</p>{/if}
	{#if unplaced > 0}
		<p class="small">
			{unplaced === 1 ? m.print_unplaced_one() : m.print_unplaced_many({ n: unplaced })}
			{#if inMovePlan}
				<a class="tap" href={furnitureUrl}>
					{unplaced === 1 ? m.print_place_one() : m.print_place_many()} →
				</a>
			{/if}
		</p>
	{/if}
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

	/* Its own height, or it would lie over the button above it where the two wrap. */
	.links .tap {
		padding-block: 0.75rem;
		margin-block: 0;
	}

	[aria-disabled='true'] {
		opacity: 0.6;
		cursor: default;
	}

	p {
		margin: 0;
		max-width: 38rem;
	}

	.said {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}

	.said > * {
		grid-area: 1 / 1;
	}

	.gone {
		visibility: hidden;
	}
</style>
