<script lang="ts">
	// The feed as a map (spec 7.8): the listings the list would show, as pins,
	// with the selected listing's key tag in a bottom sheet on the phone and in
	// a right-hand column on a wide screen. Loaded only when the map is chosen.
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { FeedItem, FeedView } from '#lib/listings/feed.ts';
	import { formatNumber, listingName } from '#lib/listings/labels.ts';
	import ListingTag from '#lib/listings/ListingTag.svelte';
	import type { CommuteSettings, TravelRow } from '#lib/places.ts';
	import TravelTimes from '#lib/places/TravelTimes.svelte';
	import type { PlaceCategory } from '#lib/supabase/database.types.ts';
	import ListingMap from './ListingMap.svelte';
	import {
		countWithoutPosition,
		hasPosition,
		pinFeatures,
		placeFeatures,
		placesNearPins
	} from './pins.ts';

	type Props = {
		/** The listings the list would show, best score first. */
		items: FeedItem[];
		areas: { id: string; name: string; center: { lat: number; lng: number } }[];
		/** The household's visible places (spec 7.8). */
		places: {
			id: string;
			name: string;
			category: PlaceCategory;
			lat: number;
			lng: number;
			is_default: boolean;
		}[];
		radiusKm: number;
		/** The member's commute, which the sheet's travel times lead with. */
		commute: CommuteSettings;
		/** The selected listing's id, '' for none. */
		selected: string;
		/** Another view or filter: the map fits its pins again. */
		fitKey: string;
		view: FeedView;
		timeZone: string;
		now: Date;
		alertThreshold: number;
		incomeMultiple: number;
		onselect: (id: string) => void;
		onlist: () => void;
		onmissing: () => void;
		onsaved: (item: FeedItem) => void;
		onhidden: (item: FeedItem) => void;
		onshown: (item: FeedItem) => void;
		/** A save or hide was taken back. */
		onfailed: (id: string) => void;
	};

	let {
		items,
		areas,
		places,
		radiusKm,
		commute,
		selected,
		fitKey,
		view,
		timeZone,
		now,
		alertThreshold,
		incomeMultiple,
		onselect,
		onlist,
		onmissing,
		onsaved,
		onhidden,
		onshown,
		onfailed
	}: Props = $props();

	let pins = $derived(pinFeatures(items));
	let placePoints = $derived(placeFeatures(places));
	/** The own places the map shows as it is now. */
	let inView = $state<string[]>([]);
	// A place far from the homes is not in the first view: the map says so, and shows it on a tap.
	let outside = $derived.by(() => {
		if (!mapSeen) return [];
		const near = new Set(placesNearPins(placePoints, pins).map((place) => place.properties.id));
		return placePoints.filter(
			({ properties: { id, own } }) => own && !near.has(id) && !inView.includes(id)
		);
	});
	/** The map has said what it shows. */
	let mapSeen = $state(false);
	let fitButton: HTMLButtonElement | undefined = $state();
	function showOutside() {
		// The button goes away once the places are in view.
		fitButton?.focus();
		map?.fitAll();
	}
	let mapLabel = $derived.by(() => {
		const count = pins.features.length;
		const own = placePoints.filter((place) => inView.includes(place.properties.id));
		return own.length === 0
			? m.map_label({ count })
			: m.map_label_places({
					count,
					places: own.map((place) => place.properties.name).join(', ')
				});
	});
	let withoutPosition = $derived(countWithoutPosition(items));
	let selectedItem = $derived(items.find(({ listing }) => listing.id === selected));
	// The rest of the listings in view, for the column beside the map.
	let rows = $derived(items.filter((item) => hasPosition(item) && item !== selectedItem));

	// A selection whose listing has left the view (hidden, filtered out) clears.
	$effect(() => {
		if (selected && !selectedItem) onselect('');
	});

	// The selected listing's travel times, fetched when it is picked (spec 7.8).
	type Travel = {
		enabled: boolean;
		transitEnabled: boolean;
		transitPaused: boolean;
		hasPosition: boolean;
		rows: TravelRow[];
	};
	let travel = $state<{ id: string; value: Travel | null; failed?: boolean }>({
		id: '',
		value: null
	});
	/** Asks again for the same listing after a failure. */
	const retryTravel = () => (travelAttempt += 1);
	let travelAttempt = $state(0);
	// Only the id: a reload of the feed must not cancel a request under way.
	let travelFor = $derived(places.length > 0 ? (selectedItem?.listing.id ?? '') : '');
	$effect(() => {
		void travelAttempt;
		const id = travelFor;
		if (!id) return;
		travel = { id, value: null };
		const controller = new AbortController();
		fetch(resolve('/(app)/listings/[id]/travel', { id }), { signal: controller.signal })
			.then((response) => {
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return response.json() as Promise<Travel>;
			})
			.then((value) => {
				travel = { id, value };
			})
			.catch(() => {
				// Aborted when another listing is picked; otherwise the sheet says so.
				if (!controller.signal.aborted) travel = { id, value: null, failed: true };
			});
		return () => controller.abort();
	});

	let hoverId = $state('');
	let breakdownFor = $state('');
	let map: { fitAll: () => void } | undefined = $state();

	// A wide screen has the column; a narrow one has the sheet.
	let wide = $state(false);
	onMount(() => {
		const query = matchMedia('(min-width: 64rem)');
		const update = () => (wide = query.matches);
		update();
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});

	// The sheet's height, so a selected pin lands above it rather than under it.
	let panelHeight = $state(0);
	// A tag that has just been picked is not measured yet, so it counts as its usual height.
	let coverBottom = $derived(wide ? 0 : Math.max(panelHeight, selectedItem ? 240 : 0) + 8);

	function onWindowKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (event.key !== 'Escape' || !selected) return;
		if (target?.closest('input, select, textarea, [role="dialog"]')) return;
		onselect('');
	}

	// A swipe down on the sheet's grip puts the sheet away.
	let swipeFrom: number | null = null;
	function gripDown(event: PointerEvent) {
		swipeFrom = event.clientY;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}
	function gripUp(event: PointerEvent) {
		if (swipeFrom !== null && event.clientY - swipeFrom > 40) onselect('');
		swipeFrom = null;
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<div class="map-view">
	<div class="map-frame">
		<div class="map-canvas">
			<ListingMap
				bind:this={map}
				{pins}
				{areas}
				places={placePoints}
				{radiusKm}
				selectedId={selectedItem?.listing.id ?? ''}
				{hoverId}
				{fitKey}
				{coverBottom}
				label={mapLabel}
				{onselect}
				onhover={(id: string) => (hoverId = id)}
				onplaces={(ids: string[]) => {
					inView = ids;
					mapSeen = true;
				}}
			/>
			<div class="map-tools">
				<button type="button" bind:this={fitButton} onclick={() => map?.fitAll()}>
					{m.map_fit_all()}
				</button>
				{#if outside.length > 0}
					<button type="button" class="outside" onclick={showOutside}>
						{outside.length === 1
							? m.map_outside_one({ name: outside[0].properties.label })
							: m.map_outside({ count: outside.length })}
					</button>
				{/if}
			</div>
		</div>

		<aside
			class="map-panel"
			class:open={Boolean(selectedItem)}
			bind:clientHeight={panelHeight}
			aria-label={selectedItem ? m.map_selected() : undefined}
		>
			{#if selectedItem}
				<div class="sheet-card">
					<div class="sheet-bar">
						<!-- Swipe down to put the sheet away; the button is the same for those who can't. -->
						<span
							class="grip"
							aria-hidden="true"
							onpointerdown={gripDown}
							onpointerup={gripUp}
							onpointercancel={() => (swipeFrom = null)}
						></span>
						<button type="button" class="link close" onclick={() => onselect('')}>
							{m.map_close()}
						</button>
					</div>
					<ul class="map-selected">
						{#key selectedItem.listing.id}
							<ListingTag
								item={selectedItem}
								{view}
								{timeZone}
								{now}
								{alertThreshold}
								{incomeMultiple}
								compact={!wide}
								breakdownOpen={breakdownFor === selectedItem.listing.id}
								ontogglebreakdown={() =>
									(breakdownFor =
										breakdownFor === selectedItem?.listing.id
											? ''
											: (selectedItem?.listing.id ?? ''))}
								onsaved={() => onsaved(selectedItem)}
								onhidden={() => onhidden(selectedItem)}
								onshown={() => onshown(selectedItem)}
								{onfailed}
							/>
						{/key}
					</ul>
					{#if places.length > 0}
						<div class="sheet-travel">
							<h3 class="box-label">{m.travel_title()}</h3>
							{#if travel.id === selectedItem.listing.id && travel.value}
								<TravelTimes travel={travel.value} compact {commute} />
							{:else if travel.id === selectedItem.listing.id && travel.failed}
								<p class="small" role="alert">
									{m.travel_failed()}
									<button type="button" class="link" onclick={retryTravel}>
										{m.autosave_retry()}
									</button>
								</p>
							{:else}
								<p class="muted small" role="status">{m.travel_loading()}</p>
							{/if}
						</div>
					{/if}
				</div>
			{:else}
				<p class="sheet-summary" role="status">
					{m.map_on_map({ count: pins.features.length })}
				</p>
			{/if}

			{#if rows.length > 0}
				<h2 class="rows-title">{m.map_more()}</h2>
				<ul class="map-rows">
					{#each rows as { listing, result, verdict } (listing.id)}
						<li
							class:hovered={hoverId === listing.id}
							onmouseenter={() => (hoverId = listing.id)}
							onmouseleave={() => (hoverId = '')}
						>
							<button
								type="button"
								class:strong={verdict === 'strong_match'}
								onfocus={() => (hoverId = listing.id)}
								onblur={() => (hoverId = '')}
								onclick={() => onselect(listing.id)}
							>
								<span class="row-score">{result.score}</span>
								<span class="row-name">{listingName(listing)}</span>
								<span class="row-facts">
									{[
										listing.rent_sek !== null
											? `${formatNumber(listing.rent_sek)} ${m.map_per_month()}`
											: null,
										listing.rooms !== null
											? m.map_row_rooms({ count: formatNumber(Number(listing.rooms)) })
											: null
									]
										.filter(Boolean)
										.join(' · ')}
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</aside>
	</div>

	<p class="map-note">
		{#if withoutPosition > 0}
			<span>{m.map_missing_position({ count: withoutPosition })}</span>
			<button type="button" class="link" onclick={onmissing}>{m.map_missing_show()}</button>
		{/if}
		<button type="button" class="link show-list" onclick={onlist}>{m.map_show_list()}</button>
	</p>
</div>

<style>
	.map-view {
		margin-bottom: 1rem;
	}

	/* Phone: the map fills the screen under the top bar and over the tabs, and the sheet sits on it. */
	.map-frame {
		position: relative;
		height: calc(100dvh - 5.25rem - var(--app-tabs-height) - var(--tab-bar-height));
		min-height: 24rem;
	}

	.map-canvas {
		position: absolute;
		inset: 0;
	}

	.map-tools {
		position: absolute;
		/* Under the credits, which open across the top of a phone until the map moves. */
		top: 3.6rem;
		left: 0.5rem;
		display: grid;
		justify-items: start;
		gap: 0.4rem;
		max-width: calc(100% - 1rem);
		/* Between the buttons the map still takes taps. */
		pointer-events: none;
	}

	.map-tools button {
		pointer-events: auto;
		min-height: 2.75rem;
		padding: 0.3rem 0.7rem;
		background: var(--color-surface);
		color: var(--color-accent);
		border: 1px solid var(--color-keyline);
		font-size: 0.9rem;
	}

	@media (hover: hover) {
		.map-tools button:hover {
			background: color-mix(in srgb, var(--color-keyline) 10%, var(--color-surface));
		}
	}

	.map-tools .outside {
		text-align: left;
		text-transform: none;
		letter-spacing: normal;
	}

	.map-panel {
		position: absolute;
		inset: auto 0.5rem 0.5rem;
		z-index: 2;
		/* Under the sheet the map still takes taps. */
		pointer-events: none;
	}

	.map-panel > :global(*) {
		pointer-events: auto;
	}

	.sheet-summary {
		margin: 0;
		padding: 0.5rem 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		font-size: 0.85rem;
		color: var(--color-muted);
	}

	.sheet-card {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		padding: 0 0.4rem 0.4rem;
		/* Only the tag's own height; a long one scrolls inside the sheet. */
		max-height: calc(100dvh - 9.25rem - var(--app-tabs-height) - var(--tab-bar-height));
		overflow-y: auto;
		/* Scrolling the tag does not carry on into the page behind it. */
		overscroll-behavior: contain;
		animation: sheet-up 240ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	@keyframes sheet-up {
		from {
			transform: translateY(110%);
		}
	}

	.sheet-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		position: sticky;
		top: 0;
		z-index: 3;
		background: var(--color-surface);
	}

	.grip {
		flex: 1;
		height: 2.75rem;
		touch-action: none;
		position: relative;
	}

	.grip::before {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		width: 2.5rem;
		height: 0.25rem;
		margin: -0.125rem 0 0 -1.25rem;
		border-radius: var(--radius);
		background: var(--color-border);
	}

	.close {
		min-height: 2.75rem;
		padding: 0 0.5rem;
		font-weight: 700;
	}

	.map-selected {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.sheet-travel {
		padding: 0.6rem 0.5rem 0.2rem;
	}

	.sheet-travel h3 {
		margin: 0 0 0.25rem;
	}

	.rows-title,
	.map-rows {
		display: none;
	}

	.map-note {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
		margin: 0.5rem 0 0;
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		font-size: 0.8rem;
		color: var(--color-muted);
	}

	.map-note .link {
		min-height: 2.75rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.8rem;
	}

	/* A wide screen: the map on the left, a fixed column on the right. */
	@media (min-width: 64rem) {
		.map-tools {
			top: 0.5rem;
		}

		.map-frame {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 24rem;
			gap: 0.75rem;
			height: calc(100dvh - 11rem);
			min-height: 32rem;
		}

		.map-canvas {
			position: relative;
		}

		.map-panel {
			position: static;
			z-index: auto;
			pointer-events: auto;
			overflow-y: auto;
			min-height: 0;
		}

		.sheet-card {
			padding: 0;
			border: none;
			max-height: none;
			overflow: visible;
			animation: none;
			background: none;
		}

		/* The column has no use for the sheet's grip. */
		.sheet-bar {
			justify-content: flex-end;
			background: none;
			position: static;
		}

		.grip {
			display: none;
		}

		.rows-title {
			display: block;
			margin: 1rem 0 0.4rem;
			padding-bottom: 0.25rem;
			font-size: 1rem;
			letter-spacing: 0.1em;
			color: var(--color-muted);
			border-bottom: 1px dashed var(--color-keyline);
		}

		.map-rows {
			display: grid;
			gap: 0.35rem;
			list-style: none;
			margin: 0;
			padding: 0;
		}

		.map-rows button {
			display: grid;
			grid-template-columns: 3rem minmax(0, 1fr);
			grid-template-areas: 'score name' 'score facts';
			align-items: center;
			column-gap: 0.5rem;
			width: 100%;
			min-height: 3rem;
			padding: 0.3rem 0.5rem;
			text-align: left;
			background: var(--color-surface);
			color: var(--color-text);
			border: 1px solid var(--color-border);
			text-transform: none;
			letter-spacing: normal;
			font-weight: 400;
		}

		.map-rows li.hovered button {
			border-color: var(--color-keyline);
			background: color-mix(in srgb, var(--color-keyline) 8%, var(--color-surface));
		}

		@media (hover: hover) {
			.map-rows button:hover {
				border-color: var(--color-keyline);
				background: color-mix(in srgb, var(--color-keyline) 8%, var(--color-surface));
			}
		}

		.map-rows button.strong {
			border-color: var(--color-keyline);
		}

		.row-score {
			grid-area: score;
			font-family: var(--font-carbon);
			font-weight: 700;
			font-size: 1.2rem;
			color: var(--color-carbon);
			text-align: center;
		}

		.row-name {
			grid-area: name;
			font-family: var(--font-label);
			font-weight: 700;
			letter-spacing: 0.03em;
			text-transform: uppercase;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.row-facts {
			grid-area: facts;
			font-size: 0.85rem;
			color: var(--color-muted);
		}

		.sheet-summary {
			margin-bottom: 0;
		}

		.show-list {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.sheet-card {
			animation: none;
		}
	}
</style>
