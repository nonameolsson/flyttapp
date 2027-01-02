<script lang="ts" generics="T">
	// The slip above the save bar of the viewing and inspection pages: what was
	// just removed with its undo, or that a removal did not reach the server.
	import { innerHeight } from 'svelte/reactivity/window';
	import { m } from '#lib/paraglide/messages.js';
	import type { Removal } from '#lib/viewing/removal.svelte.ts';
	import { photoLanguage } from '#lib/viewing/language.ts';

	let {
		removal,
		text,
		onundo,
		barHeight,
		said = false
	}: {
		removal: Removal<T>;
		/** Says what was removed. */
		text: (what: T) => string;
		onundo: () => void;
		/** The bar the slip stands on; without one it stands above the tabs. */
		barHeight?: number;
		/** The page reads the text out itself: the slip then only shows it. */
		said?: boolean;
	} = $props();
	const language = photoLanguage();

	/** Over the bar for its ten seconds when the two would take half of a small screen. */
	let height = $state(0);
	let crowded = $derived(
		barHeight !== undefined && (height + barHeight) * 2 > (innerHeight.current ?? Infinity)
	);
	let aboveBar = $derived(barHeight === undefined ? undefined : `calc(${barHeight}px + 0.5rem)`);
	let bottom = $derived(crowded ? 'max(0.5rem, env(safe-area-inset-bottom))' : aboveBar);
</script>

{#snippet close(onclick: () => void)}
	<button
		type="button"
		class="link close"
		aria-label={m.feed_notice_close({}, language())}
		{onclick}
	>
		<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
			<path d="M3 3l6 6M9 3l-6 6" />
		</svg>
	</button>
{/snippet}

{#if removal.stayed}
	<div class="undo-slip" role="alert" style:bottom={aboveBar}>
		<span class="undo-text">{m.viewing_photo_remove_failed({}, language())}</span>
		{@render close(() => (removal.stayed = false))}
	</div>
{:else if removal.what !== null}
	<div
		class="undo-slip"
		role={said ? undefined : 'status'}
		style:bottom
		bind:offsetHeight={height}
		onpointerenter={() => (removal.held = true)}
		onpointerleave={() => (removal.held = false)}
		onfocusin={() => (removal.held = true)}
		onfocusout={() => (removal.held = false)}
	>
		<span class="undo-text">{text(removal.what)}</span>
		<button type="button" class="link" onclick={onundo}>{m.feed_undo({}, language())}</button>
		{@render close(removal.settle)}
	</div>
{/if}
