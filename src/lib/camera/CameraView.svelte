<script lang="ts">
	// The homes nearby as signs over the camera's picture (spec 7.8). iPhones
	// have no augmented reality for web pages, so the signs are placed from the
	// phone's position and compass: each stands in its home's direction, not on
	// the house itself. Opened from the map; the homes are those the map shows.
	import { onMount } from 'svelte';
	import { goto, pushState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import type { Os } from '#lib/device.ts';
	import type { FeedItem } from '#lib/listings/feed.ts';
	import { formatNumber, listingName } from '#lib/listings/labels.ts';
	import {
		distanceFrom,
		nearestFirst,
		roundedDistance,
		WALK_KM,
		walkMinutes
	} from '#lib/map/near.ts';
	import { hasPosition, walkingDirectionsUrl } from '#lib/map/pins.ts';
	import {
		angleOf,
		focalLength,
		headingOf,
		homesAround,
		inRows,
		looksDown,
		project,
		TOO_ROUGH_METERS,
		turn
	} from './look.ts';
	import { Sight } from './sight.svelte.ts';

	let { items, os }: { items: FeedItem[]; os: Os } = $props();

	const sight = new Sight();
	let dialog: HTMLDialogElement | undefined = $state();
	let video: HTMLVideoElement | undefined = $state();
	let opened = $state(false);
	/** Its history entry, which "back" spends on closing it. */
	let ownsEntry = false;

	/** Straight from the tap: an iPhone only then asks about the motion sensors. */
	export function open() {
		if (!dialog || dialog.open) return;
		nudge = 0;
		chosenId = '';
		opened = true;
		dialog.showModal();
		void sight.start();
		void pushState('', { ...page.state, cameraView: true });
		ownsEntry = true;
	}

	function onPopState() {
		if (!ownsEntry) return;
		ownsEntry = false;
		dialog?.close();
	}

	function onClose() {
		sight.stop();
		opened = false;
		if (ownsEntry) {
			ownsEntry = false;
			history.back();
		}
	}

	onMount(() => () => sight.stop());

	$effect(() => {
		if (video) video.srcObject = sight.stream;
	});

	let width = $state(0);
	let height = $state(0);
	let panelHeight = $state(0);
	let barHeight = $state(0);
	let picture = $state({ width: 1920, height: 1080 });
	let rem = $state(16);
	onMount(() => {
		rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
	});

	/** A sign's width and the height of a row of them, as in the styles below. */
	let signWidth = $derived(11 * rem);
	let rowHeight = $derived(3.75 * rem);
	let focal = $derived(width && height ? focalLength({ width, height }, picture) : 1);

	/** Degrees the signs were dragged, for a compass that is a little off. */
	let nudge = $state(0);

	let tooRough = $derived(sight.fix !== null && sight.fix.accuracy > TOO_ROUGH_METERS);
	let around = $derived(sight.fix && !tooRough ? homesAround(items, sight.fix) : null);
	let nearest = $derived(sight.fix && !tooRough ? nearestFirst(items, sight.fix)[0] : undefined);
	/** How many rows there is room for between the top bar and the panel. */
	let rowRoom = $derived(
		Math.max(1, Math.min(6, Math.floor((height - barHeight - panelHeight - 2 * rem) / rowHeight)))
	);
	let rows = $derived(
		around ? inRows(around.shown, angleOf(signWidth + 8, focal), rowRoom) : { placed: [], left: 0 }
	);
	let more = $derived((around?.more ?? 0) + rows.left);
	let signs = $derived.by(() => {
		const look = sight.look;
		if (!look) return [];
		// Kept on the screen also when the phone is tilted, all rows together.
		const highest = Math.max(0, ...rows.placed.map(({ row }) => row)) + 1;
		const top = barHeight + highest * rowHeight + rem;
		const bottom = height - panelHeight - 1.5 * rem;
		return rows.placed.flatMap((home) => {
			const at = project(look, home.bearing + nudge, focal);
			if (!at || Math.abs(at.x) > width / 2 + signWidth / 2) return [];
			const ground = Math.min(bottom, Math.max(top, height / 2 + at.y));
			return [{ ...home, x: width / 2 + at.x, ground, inside: Math.abs(at.x) < width / 2 }];
		});
	});

	let chosenId = $state('');
	let chosen = $derived.by(() => {
		if (!chosenId || !around) return undefined;
		return [...around.beside, ...around.shown].find(({ listing }) => listing.id === chosenId);
	});

	/** With no home in the picture: the way to turn to the nearest, or the chosen one. */
	let guide = $derived.by(() => {
		if (!sight.look || !around || signs.some((sign) => sign.inside)) return null;
		const home = rows.placed.find(({ listing }) => listing.id === chosenId) ?? rows.placed[0];
		if (!home) return null;
		return { home, right: turn(home.bearing + nudge - headingOf(sight.look)) > 0 };
	});

	function plainDistance(km: number): string {
		const { unit, value } = roundedDistance(km);
		return unit === 'm'
			? m.map_distance_m({ value: formatNumber(value) })
			: m.map_distance_km({ value: formatNumber(value) });
	}
	/** How far a home is, as sure as the position allows. */
	function howFar(km: number): string {
		const said = distanceFrom(km, sight.fix?.accuracy ?? 0);
		if (said.close) return m.map_near_close_to();
		const value = formatNumber(said.value);
		const distance = said.unit === 'm' ? m.map_distance_m({ value }) : m.map_distance_km({ value });
		return said.about ? m.map_near_about({ distance }) : distance;
	}

	let problem = $derived.by(() => {
		switch (sight.problem) {
			case 'motion':
				return m.camera_denied_motion();
			case 'compass':
				return m.camera_no_compass();
			case 'position_denied':
				return os === 'ios' ? m.camera_denied_position_ios() : m.camera_denied_position();
			case 'position':
				return m.camera_no_position();
			default:
				return '';
		}
	});

	/** What is to be said before there is anything to show, or instead of it. */
	let message = $derived.by(() => {
		if (problem) return problem;
		if (sight.asking) return m.camera_asking();
		if (!sight.fix) return m.map_near_asking();
		if (tooRough) return m.camera_rough({ distance: plainDistance(sight.fix.accuracy / 1000) });
		if (!nearest) return m.map_near_unplaced();
		if (around && around.shown.length + around.beside.length === 0) {
			return m.camera_outside({ distance: plainDistance(nearest.km) });
		}
		if (!sight.look) return m.camera_compass_wait();
		return looksDown(sight.look) && !chosen ? m.camera_lift() : '';
	});

	// Dragging the signs sideways sets right a compass that is off.
	const DRAG_FROM = 10;
	let drag: { x: number; nudge: number; moved: boolean } | null = null;
	function onpointerdown(event: PointerEvent) {
		if (event.isPrimary) drag = { x: event.clientX, nudge, moved: false };
	}
	function onpointermove(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!drag || !event.isPrimary || signs.length === 0) return;
		const by = event.clientX - drag.x;
		if (!drag.moved) {
			if (Math.abs(by) < DRAG_FROM) return;
			// From here on it is a drag, and lifting the finger opens nothing.
			drag.moved = true;
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		nudge = turn(drag.nudge + (Math.sign(by) * angleOf(2 * Math.abs(by), focal)) / 2);
	}
	const endDrag = () => (drag = null);

	/** Opens the home in place of the camera's history entry: back leads to the map. */
	function openHome(event: MouseEvent, id: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey) return;
		event.preventDefault();
		ownsEntry = false;
		void goto(resolve('/(app)/listings/[id]', { id }), { replaceState: true });
	}

	function facts({ rent_sek, rooms, size_m2 }: FeedItem['listing']): string {
		return [
			rent_sek === null ? null : `${formatNumber(rent_sek)} ${m.map_per_month()}`,
			rooms === null ? null : m.map_row_rooms({ count: formatNumber(Number(rooms)) }),
			size_m2 === null ? null : `${formatNumber(Number(size_m2))} m²`
		]
			.filter(Boolean)
			.join(' · ');
	}
</script>

<svelte:window onpopstate={onPopState} />

<dialog bind:this={dialog} aria-labelledby="camera-title" onclose={onClose}>
	{#if opened}
		<div
			class="stage"
			role="group"
			aria-label={m.camera_title()}
			bind:clientWidth={width}
			bind:clientHeight={height}
			{onpointerdown}
			{onpointermove}
			onpointerup={endDrag}
			onpointercancel={endDrag}
		>
			<video
				bind:this={video}
				autoplay
				muted
				playsinline
				aria-hidden="true"
				onresize={() => {
					if (video?.videoWidth) {
						picture = { width: video.videoWidth, height: video.videoHeight };
					}
				}}
			></video>
			{#each signs as { listing, result, verdict, km, row, x, ground } (listing.id)}
				<button
					type="button"
					class="sign"
					class:strong={verdict === 'strong_match'}
					class:chosen={listing.id === chosenId}
					aria-pressed={listing.id === chosenId}
					style:transform="translate({x - signWidth / 2}px, {ground - (row + 1) * rowHeight}px)"
					style:z-index={listing.id === chosenId ? 20 : 12 - row}
					style:--stem="{row * rowHeight + 0.75 * rem}px"
					onclick={() => (chosenId = listing.id === chosenId ? '' : listing.id)}
				>
					<span class="score">
						<span class="visually-hidden">{m.listing_box_score()}</span>
						{result.score}
					</span>
					<span class="name">{listingName(listing)}</span>
					<span class="how-far">{howFar(km)}</span>
				</button>
			{/each}
		</div>

		<div class="bar" bind:clientHeight={barHeight}>
			<h2 id="camera-title">{m.camera_title()}</h2>
			<button type="button" aria-label={m.camera_close()} onclick={() => dialog?.close()}>
				{m.map_close()}
			</button>
		</div>

		<div class="panel" bind:clientHeight={panelHeight}>
			<p class="message" class:empty={!message} role="status">{message}</p>
			{#if sight.problem}
				<button type="button" onclick={() => void sight.start()}>{m.camera_retry()}</button>
			{:else if chosen}
				{@const { listing, result, km } = chosen}
				<div class="home">
					<span class="score" aria-hidden="true">{result.score}</span>
					<h3>{listingName(listing)}</h3>
					<p>
						<strong>{howFar(km)}</strong> · {facts(listing)}
						{#if listing.position_looked_up}· {m.listing_position_short()}{/if}
					</p>
					<p class="ways">
						<a
							class="tap"
							href={resolve('/(app)/listings/[id]', { id: listing.id })}
							onclick={(event) => openHome(event, listing.id)}
						>
							{m.map_near_open()}
						</a>
						{#if hasPosition(chosen) && km <= WALK_KM}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- an outside site -->
							<a
								class="tap"
								href={walkingDirectionsUrl(chosen.listing)}
								target="_blank"
								rel="noopener noreferrer"
							>
								{m.map_near_directions()} ↗
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
							<span>{m.map_near_walk({ minutes: walkMinutes(km) })}</span>
						{/if}
						<button type="button" class="link" onclick={() => (chosenId = '')}>
							{m.map_close()}
						</button>
					</p>
				</div>
			{/if}
			{#if around && !message}
				{#if guide}
					<p class="guide">
						<span class="arrow" aria-hidden="true">{guide.right ? '→' : '←'}</span>
						<span>
							<strong>{guide.right ? m.camera_turn_right() : m.camera_turn_left()}</strong><br />
							{m.camera_target({
								name: listingName(guide.home.listing),
								distance: howFar(guide.home.km)
							})}
						</span>
					</p>
				{/if}
				{#if !chosen}
					{#if around.beside.length > 0}
						<p>
							{m.camera_beside()}
							{#each around.beside as { listing } (listing.id)}
								<button type="button" class="link" onclick={() => (chosenId = listing.id)}>
									{listingName(listing)}
								</button>
							{/each}
						</p>
					{/if}
					{#if around.far}
						<p>{m.map_near_far_head()} {listingName(rows.placed[0].listing)}</p>
					{:else}
						<p>
							{m.camera_count({ count: around.shown.length + around.beside.length + around.more })}
							{#if more > 0}· {m.camera_more({ count: more })}{/if}
						</p>
					{/if}
					{#if sight.unsure}<p>{m.camera_unsure()}</p>{/if}
					<p class="small">
						{m.camera_nudge()}
						{#if nudge !== 0}
							<button type="button" class="link" onclick={() => (nudge = 0)}>
								{m.camera_nudge_reset()}
							</button>
						{/if}
					</p>
				{/if}
			{/if}
			{#if sight.noPicture && !sight.problem}
				<p class="small">{m.camera_no_picture()}</p>
			{/if}
		</div>
	{/if}
</dialog>

<style>
	dialog {
		width: 100vw;
		height: 100dvh;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: none;
		overflow: hidden;
		background: var(--color-shell);
		color: var(--color-shell-text);
	}

	.stage {
		position: absolute;
		inset: 0;
		overflow: hidden;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	video {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* A key tag on a pole that stands in the home's direction. */
	.sign {
		position: absolute;
		top: 0;
		left: 0;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		column-gap: 0.5rem;
		width: 11rem;
		height: 3.25rem;
		padding: 0.25rem 0.5rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		color: var(--color-text);
		font-weight: 400;
		letter-spacing: normal;
		text-align: left;
		text-transform: none;
		will-change: transform;
	}

	.sign::after {
		content: '';
		position: absolute;
		top: 100%;
		left: 50%;
		width: 2px;
		height: var(--stem);
		background: var(--color-surface);
		box-shadow: 0 0 0 1px var(--color-keyline);
	}

	.sign.chosen {
		outline: 3px solid var(--color-light);
		outline-offset: 1px;
	}

	.score {
		grid-row: span 2;
		font-family: var(--font-carbon);
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--color-carbon);
	}

	/* A strong match is lit, as on the map. */
	.sign.strong .score {
		align-self: stretch;
		display: grid;
		place-items: center;
		margin: -0.25rem 0 -0.25rem -0.5rem;
		padding: 0 0.4rem;
		background: var(--color-light);
		color: var(--color-light-ink);
	}

	.name {
		overflow: hidden;
		font-family: var(--font-label);
		font-size: 1rem;
		font-weight: 700;
		line-height: 1.2;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.how-far {
		font-size: 0.875rem;
		line-height: 1.2;
	}

	.bar {
		position: absolute;
		inset: 0 0 auto;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: calc(env(safe-area-inset-top) + 0.4rem) calc(env(safe-area-inset-right) + 0.75rem)
			0.4rem calc(env(safe-area-inset-left) + 0.75rem);
		background: var(--color-shell);
	}

	.bar h2 {
		margin: 0;
		color: inherit;
		font-size: 1.05rem;
	}

	.bar button {
		min-height: 2.75rem;
		background: transparent;
		border: 1px solid currentColor;
		color: inherit;
	}

	.panel {
		position: absolute;
		inset: auto calc(env(safe-area-inset-right) + 0.5rem) calc(env(safe-area-inset-bottom) + 0.5rem)
			calc(env(safe-area-inset-left) + 0.5rem);
		z-index: 1;
		max-width: 32rem;
		max-height: 55%;
		margin-inline: auto;
		padding: 0.6rem 0.75rem;
		overflow-y: auto;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		color: var(--color-text);
	}

	.panel p {
		margin: 0;
	}

	.panel p + p {
		margin-top: 0.3rem;
	}

	.message.empty {
		display: none;
	}

	.message + button {
		margin-top: 0.5rem;
	}

	.guide {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.arrow {
		font-size: 1.75rem;
		line-height: 1;
	}

	.small {
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	.home {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		column-gap: 0.75rem;
	}

	.home h3 {
		margin: 0;
		font-size: 1.05rem;
	}

	.home .ways {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1rem;
	}

	.home .ways > a,
	.home .ways > button {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.home .ways > button {
		margin-left: auto;
	}

	/* A phone held sideways: the panel stands in a corner, clear of the middle. */
	@media (orientation: landscape) and (max-height: 32rem) {
		.panel {
			right: auto;
			max-width: 22rem;
		}
	}
</style>
