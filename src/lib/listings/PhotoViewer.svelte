<script lang="ts">
	// A listing's photos at full size: the strip on the listing page opens
	// this over the whole screen. Swipe or use the arrows to page through;
	// drag down, Escape, the phone's back gesture or the close button to go
	// back to the page. The native dialog keeps focus inside and gives Escape
	// for free; a shallow history entry makes "back" close the photos instead
	// of leaving the listing.
	import { tick, untrack, type Snippet } from 'svelte';
	import { pushState } from '$app/navigation';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { dev } from '$app/env';
	import { largeImage, thumbnail, viewerSide } from '#lib/listings/images.ts';
	import { resetPageSize } from '#lib/zoom/page-zoom.ts';
	import { closesOnRelease, isVerticalDrag, SWIPE_HINT_KEY, wasTap } from '#lib/listings/viewer.ts';

	let {
		images,
		ids,
		title,
		onclose,
		context
	}: {
		images: string[];
		/**
		 * One per photo, for a list that can change while the viewer is open:
		 * it then stays on the photo shown, and closes when that one is gone.
		 */
		ids?: string[];
		title: string;
		/** What the household decides with, shown with the photos (address, score, Save). */
		context?: Snippet<[index: number]>;
		/** Called after the viewer closed, with the photo it was on, and its id if it is gone. */
		onclose?: (index: number, gone?: string) => void;
	} = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let track: HTMLDivElement | undefined = $state();
	let closeButton: HTMLButtonElement | undefined = $state();
	let index = $state(0);
	/** The id of the photo shown, which `index` follows. */
	let shown: string | undefined;
	/** The page has chosen another photo to show, whatever is in its place now. */
	let moved = false;
	/** Slides are rendered only once the viewer has opened, so nothing large loads before. */
	let opened = $state(false);
	/** The longest side to ask the sources for on this screen. */
	let side = $state(2000);
	/** Photos whose larger rendition has loaded: until then the strip's own image shows. */
	let ready = $state<Record<string, boolean>>({});
	/** Photos whose small rendition failed: the saved photo shows instead. */
	let smallFailed = $state<Record<string, boolean>>({});
	/** Photos that could not be loaded at all. */
	let failed = $state<Record<string, boolean>>({});
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping only, never rendered
	const started = new Set<string>();

	let hint = $state(false);
	let drag = $state<{ x: number; y: number; dy: number; vertical: boolean } | null>(null);
	let settling = $state(false);
	let fingers = 0;
	let ignoreClick = false;
	/**
	 * The viewer pushed a history entry that "back" should spend on closing it.
	 * Kept here rather than read from page.state: refreshing the page's data
	 * (after Save) replaces the entry's state without going back.
	 */
	let ownsEntry = false;

	const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	/** Opens the viewer at one photo; called from the strip on the page. */
	export async function open(at: number) {
		if (!dialog) return;
		side = viewerSide(window.innerWidth, window.innerHeight, window.devicePixelRatio);
		index = at;
		shown = ids?.[at];
		// What could not be loaded last time gets another try.
		failed = {};
		opened = true;
		dialog.showModal();
		if (!ownsEntry) {
			void pushState('', { ...page.state, photoViewer: true });
			ownsEntry = true;
		}
		closeButton?.focus();
		await tick();
		// Jump, don't glide, to the photo that was tapped.
		track?.scrollTo({ left: at * track.clientWidth, behavior: 'instant' });
		showHintOnce();
	}

	/** Goes to another photo as the list changes: the next one before this is removed. */
	export function follow(id: string) {
		shown = id;
		moved = true;
	}

	export function close() {
		dialog?.close();
	}

	/**
	 * Focus never falls out of the open viewer: when the focused control goes
	 * away (Save becomes the Sparad stamp), close takes it.
	 */
	function onFocusOut(event: FocusEvent) {
		// Only a control taken off the page (Save becoming a stamp) strands
		// focus; Tab, Shift+Tab and clicks move it on by themselves.
		const left = event.target;
		if (!(left instanceof Node)) return;
		// The control is removed, and focus settles, after this event.
		requestAnimationFrame(() => {
			if (left.isConnected || !dialog?.open) return;
			if (!dialog.contains(document.activeElement)) closeButton?.focus();
		});
	}

	/** "Back" (the phone's gesture or the browser's button) closes the photos. */
	function onPopState() {
		ownsEntry = false;
		if (dialog?.open) dialog.close();
	}

	function onDialogClose() {
		// The page behind has its own size, whatever the photo was enlarged to.
		resetPageSize();
		drag = null;
		// The hint shows once; closing must not leave it to replay on the next open.
		hint = false;
		settling = false;
		if (ownsEntry) {
			ownsEntry = false;
			history.back();
		}
		onclose?.(index, shown !== undefined && !ids?.includes(shown) ? shown : undefined);
	}

	/** What a slide shows: the strip's own small photo until the larger one has loaded. */
	function shownImage(i: number): string {
		if (ready[images[i]]) return largeImage(images[i], side);
		return dev || smallFailed[images[i]] ? images[i] : thumbnail(images[i]);
	}

	function onImageError(i: number) {
		if (shownImage(i) !== images[i] && !ready[images[i]]) smallFailed[images[i]] = true;
		else failed[images[i]] = true;
	}

	/** Starts loading the larger rendition of one photo; it replaces the small one once loaded. */
	function preload(i: number) {
		if (i < 0 || i >= images.length || started.has(images[i])) return;
		const source = images[i];
		started.add(source);
		const url = largeImage(source, side);
		if (url === shownImage(i)) return;
		const image = new Image();
		image.referrerPolicy = 'no-referrer';
		image.onload = () => (ready[source] = true);
		image.src = url;
	}

	$effect(() => {
		if (!opened) return;
		for (const i of [index, index + 1, index - 1]) preload(i);
	});

	// The household's own photos come and go while they are shown (spec 7.15).
	$effect(() => {
		if (!ids || shown === undefined) return;
		const at = ids.indexOf(shown);
		untrack(() => {
			if (!dialog?.open || (at === index && !moved)) return;
			moved = false;
			if (at < 0) return close();
			index = at;
			track?.scrollTo({ left: at * track.clientWidth, behavior: 'instant' });
		});
	});

	function go(to: number) {
		if (!track) return;
		const next = Math.max(0, Math.min(images.length - 1, to));
		// Glide to a neighbour; jump straight to the first or last photo
		// rather than sweeping past every one in between.
		const glide = Math.abs(next - index) === 1 && !reduceMotion();
		track.scrollTo({ left: next * track.clientWidth, behavior: glide ? 'smooth' : 'instant' });
	}

	function onScroll() {
		if (!track || track.clientWidth === 0) return;
		index = Math.round(track.scrollLeft / track.clientWidth);
		shown = ids?.[index];
	}

	function onKeydown(event: KeyboardEvent) {
		const to = {
			ArrowRight: index + 1,
			ArrowLeft: index - 1,
			Home: 0,
			End: images.length - 1
		}[event.key];
		if (to === undefined) return;
		event.preventDefault();
		go(to);
	}

	/** On a touch screen, the first time on this device: show that the photos swipe. */
	function showHintOnce() {
		if (images.length < 2 || reduceMotion()) return;
		if (!window.matchMedia('(hover: none)').matches) return;
		try {
			if (localStorage.getItem(SWIPE_HINT_KEY)) return;
			localStorage.setItem(SWIPE_HINT_KEY, '1');
		} catch {
			return;
		}
		hint = true;
	}

	function onTouchStart(event: TouchEvent) {
		fingers = Math.max(fingers, event.touches.length);
		if (event.touches.length !== 1) {
			drag = null;
			return;
		}
		const t = event.touches[0];
		drag = { x: t.clientX, y: t.clientY, dy: 0, vertical: false };
		settling = false;
	}

	function onTouchMove(event: TouchEvent) {
		fingers = Math.max(fingers, event.touches.length);
		if (!drag || event.touches.length !== 1) return;
		const t = event.touches[0];
		const dx = t.clientX - drag.x;
		const dy = t.clientY - drag.y;
		if (!drag.vertical && isVerticalDrag(dx, dy)) drag.vertical = true;
		if (drag.vertical) drag.dy = Math.max(0, dy);
	}

	function onTouchEnd(event: TouchEvent) {
		const t = event.changedTouches[0];
		const dx = drag && t ? t.clientX - drag.x : 0;
		const dy = drag && t ? t.clientY - drag.y : 0;
		// A drag or a pinch ends with a click on some browsers: never let it close.
		ignoreClick = !wasTap(dx, dy, fingers);
		if (event.touches.length > 0) return;
		fingers = 0;
		if (drag?.vertical && closesOnRelease(drag.dy, window.innerHeight)) {
			close();
			return;
		}
		if (drag?.vertical && drag.dy > 0 && !reduceMotion()) settling = true;
		drag = null;
	}

	/** A tap on the dark ground around a photo closes, like the close button. */
	function onClick(event: MouseEvent) {
		if (ignoreClick) {
			ignoreClick = false;
			return;
		}
		const target = event.target as HTMLElement;
		if (target === dialog || target.classList.contains('slide')) close();
	}

	const pulled = $derived(drag?.vertical ? drag.dy : 0);
</script>

<svelte:window onpopstate={onPopState} />

<dialog
	bind:this={dialog}
	class="viewer"
	data-zoomable
	aria-label={m.listing_photos_title({ title })}
	onkeydown={onKeydown}
	onclick={onClick}
	onclose={onDialogClose}
	onfocusout={onFocusOut}
	ontouchstart={onTouchStart}
	ontouchmove={onTouchMove}
	ontouchend={onTouchEnd}
	ontouchcancel={() => {
		drag = null;
		fingers = 0;
	}}
	style:--pulled={pulled || null}
>
	<div class="bar">
		{#if images.length > 1}
			<p class="count" aria-live="polite">
				<span aria-hidden="true">
					{m.listing_photo_count({ n: index + 1, total: images.length })}
				</span>
				<span class="visually-hidden">
					{m.listing_photo_position({ n: index + 1, total: images.length })}
				</span>
			</p>
		{/if}
		<button
			bind:this={closeButton}
			type="button"
			class="key close"
			aria-label={m.listing_photo_close()}
			onclick={close}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg>
		</button>
	</div>

	<div
		class="track"
		class:hint
		class:pulling={pulled > 0}
		class:settling
		bind:this={track}
		onscroll={onScroll}
		onanimationend={() => (hint = false)}
		ontransitionend={() => (settling = false)}
		tabindex="-1"
	>
		{#if opened}
			{#each images as image, i (ids?.[i] ?? i)}
				<div class="slide">
					{#if failed[image]}
						<p class="missing">{m.listing_photo_failed()}</p>
					{:else}
						<img
							src={shownImage(i)}
							alt={m.listing_photo_alt({ n: i + 1, total: images.length, title })}
							loading={Math.abs(i - index) <= 1 ? 'eager' : 'lazy'}
							decoding="async"
							referrerpolicy="no-referrer"
							onerror={() => onImageError(i)}
						/>
					{/if}
				</div>
			{/each}
		{/if}
	</div>

	{#if context}
		<div class="context">{@render context(index)}</div>
	{/if}

	{#if images.length > 1}
		<button
			type="button"
			class="key step prev"
			aria-label={m.listing_photo_prev()}
			aria-disabled={index === 0}
			onclick={() => go(index - 1)}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
		</button>
		<button
			type="button"
			class="key step next"
			aria-label={m.listing_photo_next()}
			aria-disabled={index === images.length - 1}
			onclick={() => go(index + 1)}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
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
		grid-template-rows: auto minmax(0, 1fr) auto;
		grid-template-areas: 'bar' 'track' 'context';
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

	/* The same shell as the app's header: the lamplight rule is 4px there too. */
	.bar {
		grid-area: bar;
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: max(0.5rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right)) 0.5rem
			max(0.75rem, env(safe-area-inset-left));
		border-bottom: 4px solid var(--color-rule);
	}

	/* The listing the photos belong to: a quiet line under the photo, so the
	   household can judge and act without going back to the page. */
	.context {
		grid-area: context;
		min-width: 0;
		padding: 0 max(0.75rem, env(safe-area-inset-right)) max(0.75rem, env(safe-area-inset-bottom))
			max(0.75rem, env(safe-area-inset-left));
	}

	/* The page's ring is made for paper, and in light schemes it is the shell's own
	   colour: whatever the page puts here gets the ring of the viewer's keys. */
	.context :global(:focus-visible) {
		outline-color: var(--color-shell-text);
	}

	.count {
		position: relative;
		margin: 0;
		font-family: var(--font-carbon);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	/* Square keys with a keyline, like every other control in the app. */
	.key {
		display: inline-grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		border: 1px solid var(--color-shell-muted);
		border-radius: var(--radius);
		background: var(--color-shell);
		color: var(--color-shell-text);
		cursor: pointer;
	}

	.close {
		margin-left: auto;
	}

	.key:hover:not([aria-disabled='true']) {
		border-color: var(--color-shell-text);
	}

	/* Still focusable at the first and last photo, so focus never drops to the page. */
	.key[aria-disabled='true'] {
		border-color: color-mix(in srgb, var(--color-shell-muted) 35%, transparent);
		cursor: default;
	}

	/* Only the arrow dims: a focus ring on a disabled key stays at full strength. */
	.key[aria-disabled='true'] svg {
		opacity: 0.35;
	}

	.key:focus-visible {
		/* The shell's own text colour: the rule colour is lamplight, and in
		   Marin it is a red too dark against the shell for a focus ring. */
		outline: 2px solid var(--color-shell-text);
		outline-offset: 2px;
	}

	.key svg {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* One photo per screen; swipe snaps to the next. Vertical drags are the
	   viewer's own (drag down to close), so the browser only pans sideways. */
	.track {
		grid-area: track;
		display: flex;
		min-height: 0;
		overflow-x: auto;
		overflow-y: hidden;
		scroll-snap-type: x mandatory;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
		touch-action: pan-x pinch-zoom;
		outline: none;
	}

	.track::-webkit-scrollbar {
		display: none;
	}

	/* Dragged down: the photo follows the finger and dims toward closing. */
	.track.pulling {
		translate: 0 calc(var(--pulled) * 1px);
		opacity: calc(1 - var(--pulled) / 600);
	}

	.track.settling {
		transition:
			translate 200ms cubic-bezier(0.16, 1, 0.3, 1),
			opacity 200ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	/* The first time on a touch screen: the strip leans to show the next photo. */
	.track.hint {
		animation: swipe-hint 900ms cubic-bezier(0.16, 1, 0.3, 1) 350ms;
	}

	@keyframes swipe-hint {
		40% {
			translate: -2.5rem 0;
		}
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
	}

	/* A photo that could not be loaded: a dashed frame that says so. */
	.missing {
		display: grid;
		place-items: center;
		width: min(100%, 24rem);
		aspect-ratio: 4 / 3;
		margin: 0;
		padding: 1rem;
		border: 1px dashed var(--color-shell-muted);
		border-radius: var(--radius);
		color: var(--color-shell-muted);
		font-family: var(--font-label);
		font-size: 0.9rem;
		letter-spacing: 0.08em;
		text-align: center;
		text-transform: uppercase;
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

	/* Touch screens: no arrows (swipe), and the bar sits at the bottom where
	   the thumb reaches it. */
	@media (hover: none) {
		.step {
			display: none;
		}

		.viewer[open] {
			grid-template-rows: minmax(0, 1fr) auto auto;
			grid-template-areas: 'track' 'context' 'bar';
		}

		.context {
			padding-bottom: 0.75rem;
		}

		.bar {
			padding: 0.5rem max(0.75rem, env(safe-area-inset-right))
				max(0.5rem, env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-left));
			border-top: 4px solid var(--color-rule);
			border-bottom: none;
		}

		.slide {
			padding: max(0.75rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right))
				0.75rem max(0.75rem, env(safe-area-inset-left));
		}
	}

	/* A phone on its side has little height to spare: the listing and the
	   bar share one row under the photo, the lamplight rule across both. */
	@media (hover: none) and (orientation: landscape) and (max-height: 32rem) {
		.viewer[open] {
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-rows: minmax(0, 1fr) auto;
			grid-template-areas: 'track track' 'context bar';
		}

		.context {
			align-self: stretch;
			display: grid;
			align-items: center;
			padding: 0.5rem 0 max(0.5rem, env(safe-area-inset-bottom))
				max(0.75rem, env(safe-area-inset-left));
			border-top: 4px solid var(--color-rule);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.viewer[open] {
			animation: none;
		}

		.track.hint {
			animation: none;
		}

		.track.pulling {
			translate: none;
		}
	}
</style>
