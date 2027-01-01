<script lang="ts">
	// The inspection on moving in (issue #224, spec 7.19): the button that makes
	// it, then the report itself (Inspection.svelte).
	import { enhance } from '$app/forms';
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Inspection from './Inspection.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Flytten is about this home, and holds its plan. */
	const inTab = $derived((browser ? unread.move : data.move)?.id === data.listing.id);
</script>

<svelte:head>
	<title>{m.inspection_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

{#if data.inspection}
	<Inspection {data} {inTab} state={data.inspection} />
{:else}
	<p class="back">
		{#if inTab}
			<a class="tap" href={resolve('/(app)/move')}>← {m.nav_move()}</a>
		{:else}
			<a class="tap" href={resolve('/(app)/listings/[id]/move', { id: data.listing.id })}>
				← {m.move_title()}
			</a>
		{/if}
	</p>
	<h1>{m.inspection_title()}</h1>
	{#if form?.actionError}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	<p class="intro">{m.inspection_intro()}</p>
	<form method="POST" action="?/start" use:enhance={kept()}>
		<button type="submit">{m.inspection_start()}</button>
	</form>
	<p class="muted small intro">{m.inspection_start_note()}</p>
{/if}

<style>
	.back {
		margin: 0 0 0.25rem;
	}

	.intro {
		max-width: 40rem;
	}
</style>
