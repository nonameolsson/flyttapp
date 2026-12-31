<script lang="ts">
	// Pull down at the top of the feed to ask the server for the homes as they
	// are now (spec 7.2). Only in the installed app, which has no reload button:
	// in a browser tab the browser's own pull to refresh does this. It asks our
	// server, never the listing sites; those are fetched hourly.
	import { onDestroy, tick } from 'svelte';
	import { reloadPage } from '#lib/instant/instant.ts';
	import { install } from '#lib/install/state.svelte.ts';
	import { saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { labelParts } from '#lib/listings/search-chips.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { arrivals, direction, hasChanged, type Home, RELEASE_PX, tagOffset } from './pull.ts';

	type Props = {
		/** Every home the page has, whatever the view and filters. */
		listings: readonly Home[];
		/** Those the feed marks as new. */
		newIds: readonly string[];
		/** Those on screen with the view and filters as they are. */
		shownIds: readonly string[];
		/** When the listing sites were last read, as a time of day. */
		fetchedAt: string | null;
		/** Brings the homes that just came to the top of the list. */
		onshow: (ids: readonly string[]) => void;
		/** Off while the page shows something that is dragged itself (the map). */
		enabled: boolean;
	};
	let { listings, newIds, shownIds, fetchedAt, onshow, enabled }: Props = $props();

	/** Long enough to be seen when the server answers at once. */
	const SHOWN_AT_LEAST_MS = 500;
	const NOTHING_MS = 2400;
	const ARRIVED_MS = 8000;

	const active = $derived(install.standalone && enabled);

	let phase = $state<'idle' | 'pulling' | 'running' | 'done'>('idle');
	let offset = $state(0);
	/** What the tag says. Kept while it goes back up, so the words hold still. */
	let face = $state.raw<{ text: string; note?: string; done?: boolean; arrived?: string[] }>({
		text: m.feed_refresh_pull()
	});
	/** Where the header ends: the tag hangs from it, also when the page scrolls. */
	let top = $state(0);
	let tag = $state<HTMLElement>();
	/** More than 1 when large text makes the tag taller: it then comes further down. */
	let stretch = $state(1);
	let failed = '';
	let timer: ReturnType<typeof setTimeout> | undefined;
	let gone = false;

	const ready = $derived(offset >= RELEASE_PX);

	// The header's brand bar scrolls away under the tag.
	$effect(() => {
		if (phase === 'idle') return;
		window.addEventListener('scroll', place, { passive: true });
		return () => window.removeEventListener('scroll', place);
	});

	onDestroy(() => {
		gone = true;
		clearTimeout(timer);
	});

	const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

	function place() {
		const header = document.querySelector('.app-header');
		top = header ? header.getBoundingClientRect().bottom : 0;
		stretch = Math.max(1, ((tag?.offsetHeight ?? 0) + 8) / RELEASE_PX);
	}

	async function refresh() {
		if (phase === 'running') return;
		clearTimeout(timer);
		place();
		phase = 'running';
		face = { text: m.feed_refresh_running() };
		offset = RELEASE_PX;
		// Taken away first, so that failing again shows and is read out again.
		if (failed && saveFailure.current?.text === failed) saveFailure.clear();
		failed = '';
		const before = listings;
		const [reached] = await Promise.all([reloadPage(), wait(SHOWN_AT_LEAST_MS)]);
		if (gone) return;
		if (!reached) {
			failed = navigator.onLine ? m.feed_refresh_failed() : m.feed_refresh_offline();
			saveFailure.show(failed);
			close();
			return;
		}
		await tick();
		const ids = arrivals(before, newIds);
		const shown = ids.filter((id) => shownIds.includes(id)).length;
		const count = shown || ids.length;
		face =
			count === 0
				? {
						text: hasChanged(before, listings) ? m.feed_refresh_changed() : m.feed_refresh_none(),
						note: fetchedAt ? m.feed_refresh_sites_read({ time: fetchedAt }) : undefined,
						done: true
					}
				: {
						text: count === 1 ? m.feed_refresh_new_one() : m.feed_refresh_new_many({ count }),
						note: shown ? undefined : m.feed_refresh_outside(),
						done: true,
						arrived: ids
					};
		phase = 'done';
		await tick();
		// The answer can be taller than the word before it.
		place();
		closeAfter(count === 0 ? NOTHING_MS : ARRIVED_MS);
	}

	/** Not while a keyboard or a screen reader stands on it. */
	function closeAfter(ms: number) {
		timer = setTimeout(() => (document.activeElement === tag ? closeAfter(ms) : close()), ms);
	}

	function show() {
		clearTimeout(timer);
		close();
		onshow(face.arrived ?? []);
	}

	function close() {
		phase = 'idle';
		offset = 0;
	}

	/** Something under the finger that scrolls or is dragged on its own. */
	function ownsTouch(target: EventTarget | null): boolean {
		for (let el = target as Element | null; el && el !== document.body; el = el.parentElement) {
			if (el.scrollTop > 0 || el.matches('dialog, input[type="range"]')) return true;
		}
		return false;
	}

	$effect(() => {
		if (!active) return;
		let start: { id: number; x: number; y: number } | null = null;

		const begin = (event: TouchEvent) => {
			const touch = event.touches[0];
			if (event.touches.length > 1) return cancel();
			if (phase === 'running' || window.scrollY > 0 || ownsTouch(event.target)) return;
			start = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
		};
		const move = (event: TouchEvent) => {
			const touch = [...event.touches].find(({ identifier }) => identifier === start?.id);
			if (!start || !touch) return;
			const dx = touch.clientX - start.x;
			const dy = touch.clientY - start.y;
			if (phase !== 'pulling') {
				const heading = direction(dx, dy);
				if (heading === 'other') start = null;
				if (heading !== 'pull') return;
				clearTimeout(timer);
				place();
				phase = 'pulling';
			}
			// The page stays still under the tag, and a pull is not a tap.
			if (event.cancelable) event.preventDefault();
			offset = tagOffset(dy);
			face = { text: ready ? m.feed_refresh_release() : m.feed_refresh_pull() };
		};
		const cancel = () => {
			start = null;
			if (phase === 'pulling') close();
		};
		const end = () => {
			if (phase === 'pulling' && ready) void refresh();
			else if (phase === 'pulling') close();
			start = null;
		};

		window.addEventListener('touchstart', begin, { passive: true });
		window.addEventListener('touchmove', move, { passive: false });
		window.addEventListener('touchend', end);
		window.addEventListener('touchcancel', cancel);
		// Android's installed app has a pull to refresh of its own, which reloads
		// the whole app, and an iPhone's page would bounce.
		const root = document.documentElement;
		root.style.overscrollBehaviorY = 'none';
		return () => {
			window.removeEventListener('touchstart', begin);
			window.removeEventListener('touchmove', move);
			window.removeEventListener('touchend', end);
			window.removeEventListener('touchcancel', cancel);
			root.style.overscrollBehaviorY = '';
			cancel();
		};
	});
</script>

{#if install.standalone}
	<!-- The same for those who cannot pull: a screen reader or a keyboard finds it here. -->
	<button type="button" class="secondary refresh-button" onclick={refresh}>
		{m.feed_refresh_button()}
	</button>
	<p class="visually-hidden" role="status">
		{#if phase === 'running' || phase === 'done'}{face.text} {face.note}{/if}
	</p>
	<div class="pull" style:top="{top}px">
		<svelte:element
			this={face.arrived ? 'button' : 'div'}
			bind:this={tag}
			type={face.arrived ? 'button' : undefined}
			onclick={face.arrived ? show : undefined}
			role={face.arrived ? undefined : 'presentation'}
			aria-hidden={face.arrived ? undefined : true}
			class="pull-tag"
			class:following={phase === 'pulling'}
			class:out={phase !== 'idle'}
			class:running={phase === 'running'}
			style:--offset="{offset * stretch}px"
			style:--turn="{Math.min(offset / RELEASE_PX, 1) * 270}deg"
		>
			<span class="pull-hole"></span>
			<span class="pull-text">
				{#each labelParts(face.text) as part, i (i)}{#if part.figure}<span class="carbon">
							{part.text}
						</span>{:else}{part.text}{/if}{/each}
				{#if face.note}<span class="pull-note">{face.note}</span>{/if}
			</span>
			{#if face.arrived}
				<span class="pull-show">{m.feed_refresh_show()}</span>
			{:else}
				<svg class="pull-icon" viewBox="0 0 20 20" aria-hidden="true">
					{#if face.done}
						<path d="M4 10.5l4 4 8-9" />
					{:else}
						<path d="M16 10a6 6 0 1 1-1.8-4.3M16 2.8v3.4h-3.4" />
					{/if}
				</svg>
			{/if}
		</svelte:element>
	</div>
{/if}

<style>
	/* Over the page also when it shows, so nothing moves under it. */
	.refresh-button {
		position: absolute;
		z-index: 4;
	}

	.refresh-button:focus-visible {
		background: var(--color-surface);
	}

	.refresh-button:not(:focus-visible) {
		width: 1px;
		height: 1px;
		min-height: 0;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/* From the header's lower edge down, which stays when the page scrolls. */
	.pull {
		position: fixed;
		left: 0;
		/* Of the screen, also when large text makes something on the page wider. */
		width: 100vw;
		z-index: 4;
		height: 10rem;
		overflow: hidden;
		display: flex;
		justify-content: center;
		align-items: flex-start;
		pointer-events: none;
	}

	/* A key tag: the hole, the words, and the sign that turns while it works. */
	.pull-tag {
		display: flex;
		align-items: center;
		gap: min(0.6rem, 2.5vw);
		min-height: 2.5rem;
		/* As wide as the row it hangs over, so it never cuts a word in two. */
		width: min(100% - 1.5rem, 44.5rem);
		box-sizing: border-box;
		padding: 0.35rem min(0.85rem, 4vw);
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.9rem;
		line-height: 1.2;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-text);
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		pointer-events: auto;
		visibility: hidden;
		transform: translateY(calc(-100% + var(--offset)));
		transition:
			transform 160ms ease-in,
			visibility 0s 160ms;
	}

	.pull-tag.out {
		visibility: visible;
		transition: transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	.pull-tag.following {
		transition: none;
	}

	button.pull-tag {
		text-align: start;
		min-height: 2.75rem;
		cursor: pointer;
	}

	.pull-text {
		flex: 1;
		min-width: 0;
	}

	.pull-note {
		display: block;
		font-family: var(--font-body);
		font-weight: 400;
		font-size: 0.85rem;
		letter-spacing: 0;
		text-transform: none;
		color: var(--color-muted);
	}

	.pull-show {
		flex: none;
		color: var(--color-accent);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}

	.pull-hole {
		flex: none;
		width: 0.6rem;
		height: 0.6rem;
		box-sizing: border-box;
		border: 1px solid var(--color-keyline);
		border-radius: 50%;
		background: var(--color-bg);
	}

	.pull-icon {
		flex: none;
		width: 1.1rem;
		height: 1.1rem;
		fill: none;
		stroke: var(--color-accent);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.following .pull-icon {
		transform: rotate(var(--turn));
	}

	.running .pull-icon {
		animation: pull-turn 900ms linear infinite;
	}

	@keyframes pull-turn {
		from {
			transform: rotate(270deg);
		}
		to {
			transform: rotate(630deg);
		}
	}

	/* The tag still follows the finger; nothing moves by itself. */
	@media (prefers-reduced-motion: reduce) {
		.running .pull-icon {
			animation: none;
		}
	}
</style>
