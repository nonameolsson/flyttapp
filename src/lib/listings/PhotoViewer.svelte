<script lang="ts">
	// A listing's photos at full size: the strip on the listing page opens
	// this over the whole screen. Swipe or use the arrows to page through,
	// Escape or the close button to go back to the page. The native dialog
	// keeps focus inside and gives Escape for free.
	import { m } from '#lib/paraglide/messages.js';
	import { largeImage } from '#lib/listings/images.ts';

	let { images, title }: { images: string[]; title: string } = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let track: HTMLDivElement | undefined = $state();
	let closeButton: HTMLButtonElement | undefined = $state();
	let index = $state(0);
	/** Photos whose larger rendition failed: show the saved address instead. */
	let fallback = $state<Record<number, boolean>>({});

	/** Opens the viewer at one photo; called from the strip on the page. */
	export function open(at: number) {
		if (!dialog || !track) return;
		index = at;
		dialog.showModal();
		// Start on the close button, not on the link that leaves the app; the
		// arrow keys page from there.
		closeButton?.focus();
		// Jump, don't glide, to the photo that was tapped.
		track.scrollTo({ left: at * track.clientWidth, behavior: 'instant' });
	}

	function go(to: number) {
		if (!track) return;
		const next = Math.max(0, Math.min(images.length - 1, to));
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		track.scrollTo({ left: next * track.clientWidth, behavior: reduce ? 'instant' : 'smooth' });
	}

	function onScroll() {
		if (!track || track.clientWidth === 0) return;
		index = Math.round(track.scrollLeft / track.clientWidth);
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowRight') {
			event.preventDefault();
			go(index + 1);
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault();
			go(index - 1);
		}
	}

	/** A tap on the dark ground around a photo closes, like the close button. */
	function onClick(event: MouseEvent) {
		const target = event.target as HTMLElement;
		if (target === dialog || target.classList.contains('slide')) dialog?.close();
	}
</script>

<dialog
	bind:this={dialog}
	class="viewer"
	aria-label={m.listing_photos_title({ title })}
	onkeydown={onKeydown}
	onclick={onClick}
>
	<div class="bar">
		<p class="count" aria-live="polite">
			{m.listing_photo_count({ n: index + 1, total: images.length })}
		</p>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the photo's own address, outside the app -->
		<a class="original" href={images[index]} target="_blank" rel="noopener noreferrer">
			{m.listing_photo_original()}
		</a>
		<button
			bind:this={closeButton}
			type="button"
			class="round close"
			onclick={() => dialog?.close()}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg>
			<span class="visually-hidden">{m.listing_photo_close()}</span>
		</button>
	</div>

	<div class="track" bind:this={track} onscroll={onScroll}>
		{#each images as image, i (image)}
			<div class="slide">
				<img
					src={fallback[i] ? image : largeImage(image)}
					alt={m.listing_photo_alt({ n: i + 1, total: images.length, title })}
					loading={Math.abs(i - index) <= 1 ? 'eager' : 'lazy'}
					decoding="async"
					referrerpolicy="no-referrer"
					onerror={() => {
						if (!fallback[i] && largeImage(image) !== image) fallback[i] = true;
					}}
				/>
			</div>
		{/each}
	</div>

	{#if images.length > 1}
		<button
			type="button"
			class="round step prev"
			disabled={index === 0}
			onclick={() => go(index - 1)}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
			<span class="visually-hidden">{m.listing_photo_prev()}</span>
		</button>
		<button
			type="button"
			class="round step next"
			disabled={index === images.length - 1}
			onclick={() => go(index + 1)}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
			<span class="visually-hidden">{m.listing_photo_next()}</span>
		</button>
	{/if}
</dialog>

<style>
	/* The dark of the shell, so the photo is the only lit thing on screen. */
	.viewer {
		position: fixed;
		inset: 0;
		width: 100%;
		max-width: none;
		height: 100%;
		max-height: none;
		margin: 0;
		padding: 0;
		border: none;
		background: var(--color-shell);
		color: var(--color-shell-text);
		overscroll-behavior: contain;
	}

	.viewer[open] {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		animation: viewer-in 180ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	.viewer::backdrop {
		background: var(--color-shell);
	}

	@keyframes viewer-in {
		from {
			opacity: 0;
		}
	}

	.bar {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: max(0.5rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right)) 0.5rem
			max(0.75rem, env(safe-area-inset-left));
		border-bottom: 2px solid var(--color-rule);
	}

	.count {
		margin: 0;
		font-family: var(--font-carbon);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.original {
		margin-left: auto;
		color: var(--color-shell-text);
		font-family: var(--font-label);
		font-size: 0.9rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-underline-offset: 0.2em;
	}

	.round {
		display: inline-grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		border: 1px solid var(--color-shell-muted);
		border-radius: 50%;
		background: var(--color-shell);
		color: var(--color-shell-text);
		cursor: pointer;
	}

	.round:hover:not(:disabled) {
		border-color: var(--color-shell-text);
	}

	.round:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.round:focus-visible,
	.original:focus-visible {
		/* The shell's own text colour: the rule colour is lamplight, and in
		   Marin it is a red too dark against the shell for a focus ring. */
		outline: 2px solid var(--color-shell-text);
		outline-offset: 2px;
	}

	.round svg {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* One photo per screen; swipe snaps to the next. */
	.track {
		display: flex;
		min-height: 0;
		overflow-x: auto;
		overflow-y: hidden;
		scroll-snap-type: x mandatory;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
	}

	.track::-webkit-scrollbar {
		display: none;
	}

	.slide {
		/* A flex box stretched to the track's height, so the photo's
		   max-height has a definite height to resolve against (in a grid
		   row of auto height it resolved to nothing and tall photos were
		   cropped). */
		flex: 0 0 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.75rem max(0.75rem, env(safe-area-inset-right))
			max(0.75rem, env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-left));
		scroll-snap-align: start;
		scroll-snap-stop: always;
	}

	.slide img {
		min-width: 0;
		min-height: 0;
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
		border-radius: var(--radius);
		/* Pinch-zoom on the photo, as in the phone's own photo viewer. */
		touch-action: pan-x pinch-zoom;
	}

	/* The arrows sit over the photo's edges; on a phone the swipe is the
	   main way, so they stay small and out of the photo's middle. */
	.step {
		position: absolute;
		top: 50%;
		translate: 0 -50%;
	}

	.prev {
		left: max(0.75rem, env(safe-area-inset-left));
	}

	.next {
		right: max(0.75rem, env(safe-area-inset-right));
	}

	@media (hover: none) {
		.step {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.viewer[open] {
			animation: none;
		}
	}
</style>
