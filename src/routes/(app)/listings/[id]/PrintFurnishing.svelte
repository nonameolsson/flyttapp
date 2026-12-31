<script lang="ts">
	// The furniture plan on paper for the day of the move (spec 7.21, 7.19), on the furniture
	// page and in the moving plan.
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';

	let {
		listingId,
		unsaved = false
	}: {
		listingId: string;
		/** A move has not reached the server, and so is not in the PDF. */
		unsaved?: boolean;
	} = $props();

	const address = $derived(resolve('/(app)/listings/[id]/furniture/print.pdf', { id: listingId }));

	let offline = $state(false);
	function download(event: MouseEvent) {
		offline = !navigator.onLine;
		// Without a connection the link would only give a failed download.
		if (offline) event.preventDefault();
	}
</script>

<svelte:window ononline={() => (offline = false)} />

<div class="print">
	<div class="links">
		<a class="button secondary" href={address} download onclick={download}>
			{m.print_furnishing()}
		</a>
		<a class="tap" href="{address}?signs" download onclick={download}>{m.print_signs()}</a>
	</div>
	<p class="muted small">{m.print_hint()}</p>
	{#if unsaved}<p class="error small">{m.print_unsaved()}</p>{/if}
	{#if offline}<p class="error small" role="alert">{m.print_offline()}</p>{/if}
</div>

<style>
	.print {
		display: grid;
		gap: 0.5rem;
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.25rem;
	}

	.links .tap {
		padding-block: 0.75rem;
	}

	p {
		margin: 0;
		max-width: 38rem;
	}
</style>
