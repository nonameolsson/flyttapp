<script lang="ts">
	// The feed as a map (spec 7.8): the listings the list would show, as pins,
	// with the selected listing's key tag in a bottom sheet on the phone and in
	// a right-hand column on a wide screen. Loaded only when the map is chosen.
	import { onMount, tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { FeedItem, FeedView } from '#lib/listings/feed.ts';
	import { formatNumber, listingName } from '#lib/listings/labels.ts';
	import ListingTag from '#lib/listings/ListingTag.svelte';
	import {
		commutePlaces,
		commuteStops,
		type CommuteSettings,
		type TravelRow
	} from '#lib/places.ts';
	import { travelBy, travelModeLabel, travelText } from '#lib/places/labels.ts';
	import PlaceSymbol from '#lib/places/PlaceSymbol.svelte';
	import TravelTimes from '#lib/places/TravelTimes.svelte';
	import { distanceKm } from '#lib/scoring.ts';
	import type { PlaceCategory } from '#lib/supabase/database.types.ts';
	import ListingMap from './ListingMap.svelte';
	import { NearMe } from './near-me.svelte.ts';
	import { followSpots, nearestFirst, NEAR_KM, roundedDistance, tooInexact } from './near.ts';
	import {
		countWithoutPosition,
		hasPosition,
		pinFeatures,
		placeFeatures,
		shortName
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

	// A wide screen has the column; a narrow one has the sheet.
	let wide = $state(false);
	onMount(() => {
		const query = matchMedia('(min-width: 64rem)');
		const update = () => (wide = query.matches);
		update();
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});

	// "Near me" (issue #194): the position stays here in the browser.
	const near = new NearMe();
	onMount(() => {
		near.resume();
		return () => near.leave();
	});
	/** The position, when it is exact enough to measure from. */
	let here = $derived(near.fix && !tooInexact(near.fix) ? near.fix : null);
	let byDistance = $derived(here ? nearestFirst(items, here) : []);
	let kmOf = $derived(new Map(byDistance.map(({ listing, km }) => [listing.id, km])));
	let nearest = $derived(byDistance[0]);
	/** No home is close: the note names the nearest one, and the map keeps both in view. */
	let far = $derived(!selected && nearest !== undefined && nearest.km > NEAR_KM);
	/** On, but the map looks elsewhere: the button then brings it back. */
	let lookingAway = $derived(near.on && !near.following);
	let nearButton: HTMLButtonElement | undefined = $state();
	let nearWidth = $state(0);
	let peekLink: HTMLAnchorElement | undefined = $state();
	let follow = $derived(
		near.following && near.fix
			? followSpots(
					near.fix,
					nearest ? { lat: nearest.listing.lat!, lng: nearest.listing.lng!, km: nearest.km } : null
				)
			: null
	);

	function distanceText(km: number): string {
		const { unit, value } = roundedDistance(km);
		return unit === 'm'
			? m.map_distance_m({ value: formatNumber(value) })
			: m.map_distance_km({ value: formatNumber(value) });
	}
	const awayText = (km: number) => m.map_away({ distance: distanceText(km) });

	function toggleNear() {
		near.toggle();
		if (near.following) {
			// The sheet shows what is near, rather than the home chosen before.
			chosenOrder = 'near';
			expandedFor = '';
			placeId = '';
			placesOpen = false;
			onselect('');
		} else if (chosenOrder === 'near') chosenOrder = '';
	}

	/** What "Near me" has to say; '' for nothing. */
	let nearNote = $derived.by(() => {
		if (near.problem === 'denied') return m.map_near_denied();
		if (near.problem === 'unavailable') return m.map_near_unavailable();
		if (near.asking) return m.map_near_asking();
		if (near.fix && tooInexact(near.fix)) {
			return m.map_near_inexact({ distance: distanceText(near.fix.accuracy / 1000) });
		}
		if (!here || selected) return '';
		if (!nearest) return m.map_near_unplaced();
		if (!far) return '';
		return m.map_near_far({
			name: listingName(nearest.listing),
			distance: distanceText(nearest.km)
		});
	});

	// What a screen reader is told: once for each new message, not for every new
	// distance in the same one.
	let nearMessage = $derived(nearNote || (here && !selected ? m.map_near_sorted() : ''));
	let nearKind = $derived(
		[
			near.problem,
			near.asking,
			Boolean(near.fix && tooInexact(near.fix)),
			Boolean(here),
			Boolean(selected),
			nearest === undefined,
			far && nearest?.listing.id
		].join()
	);
	let nearSaid = $derived.by(() => {
		void nearKind;
		return untrack(() => nearMessage);
	});

	/** A home chosen in a list. The list beside the phone's map goes away with that. */
	async function choose(id: string, row: HTMLElement) {
		const fromNearList = row.closest('.near-rows') !== null;
		onselect(id);
		if (!fromNearList) return;
		await tick();
		peekLink?.focus({ preventScroll: true });
	}

	let pins = $derived(pinFeatures(items));
	/** The own places, those the member's commute counts first: they get their names first. */
	let ownPlaces = $derived.by(() => {
		const own = places.filter((place) => !place.is_default);
		const counted = new Set(commutePlaces(places, commute).map((place) => place.id));
		return [
			...own.filter((place) => counted.has(place.id)),
			...own.filter((place) => !counted.has(place.id))
		];
	});
	let placePoints = $derived(
		placeFeatures([...ownPlaces, ...places.filter((place) => place.is_default)])
	);
	/** The map has said what it shows. */
	let mapSeen = $state(false);
	/** The own places the map shows as it is now, not counting what the sheet covers. */
	let inView = $state<string[]>([]);
	// The map says which own places it does not show, and shows them on a tap.
	let outside = $derived(
		mapSeen ? placePoints.filter(({ properties: { id, own } }) => own && !inView.includes(id)) : []
	);
	let fitButton: HTMLButtonElement | undefined = $state();
	function showOutside() {
		// The button goes away once the places are in view.
		fitButton?.focus();
		near.unfollow();
		map?.showPlaces(outside.map((place) => place.properties.id));
	}

	/** The place whose name the map shows in full; '' for none, 'id,id' for a shared spot. */
	let placeId = $state('');
	let placesOpen = $state(false);
	let placesButton: HTMLButtonElement | undefined = $state();
	/** Says what a place chosen in the list or the table shows, for those who can't see it. */
	let placeSaid = $state('');

	function closePlaces() {
		placesOpen = false;
		placesButton?.focus();
	}

	/** Shows one place on the map: from the list of places, or from the travel times. */
	function showPlace(id: string) {
		near.unfollow();
		if (placesOpen) closePlaces();
		expandedFor = '';
		placeId = id;
		const name = places.find((place) => place.id === id)?.name ?? '';
		const way = placeNotes[id];
		placeSaid =
			way && selectedItem
				? `${name}, ${m.map_place_from({ time: way, name: listingName(selectedItem.listing) })}`
				: name;
		// The sheet folds first, so the map knows what it leaves free.
		void tick().then(() => map?.showPlaces([id]));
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
	/** "9 600 kr/mån · 3 rum · 80 m²", what is known of it. */
	function facts({ rent_sek, rooms, size_m2 }: FeedItem['listing']): string {
		return [
			rent_sek === null ? null : `${formatNumber(rent_sek)} ${m.map_per_month()}`,
			rooms === null ? null : m.map_row_rooms({ count: formatNumber(Number(rooms)) }),
			size_m2 === null ? null : `${formatNumber(Number(size_m2))} m²`
		]
			.filter(Boolean)
			.join(' · ');
	}
	let withoutPosition = $derived(countWithoutPosition(items));
	let selectedItem = $derived(items.find(({ listing }) => listing.id === selected));

	// The column beside the map: by score, by how near the member is, or by the
	// way to one of the places. Without a position it goes back to the score.
	let chosenOrder = $state(near.wanted ? 'near' : '');
	let order = $derived(chosenOrder === 'near' && !here ? '' : chosenOrder);
	let orderPlace = $derived(ownPlaces.find((place) => place.id === order));
	/** The place the rows give the way to: the one they are ordered by, the tapped one, or the commute's first. */
	let wayTo = $derived(
		orderPlace ??
			ownPlaces.find((place) => place.id === placeId) ??
			ownPlaces.find((place) => commutePlaces(places, commute)[0]?.id === place.id)
	);
	// The minutes from every home to a place, asked for once per place.
	let waysTo = $state<Record<string, Record<string, number | null>>>({});
	let wayId = $derived(wide ? (wayTo?.id ?? '') : '');
	$effect(() => {
		const id = wayId;
		if (!id || untrack(() => waysTo[id])) return;
		const controller = new AbortController();
		const query = new URLSearchParams({ place: id, mode: commute.commute_mode });
		fetch(`${resolve('/(app)/listings/travel')}?${query}`, { signal: controller.signal })
			.then((response) => {
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return response.json() as Promise<{ minutes: Record<string, number | null> }>;
			})
			.then(({ minutes }) => {
				waysTo[id] = minutes;
			})
			// Without the times the rows go by distance, which is known here.
			.catch(() => {});
		return () => controller.abort();
	});
	function wayFrom(item: FeedItem) {
		const { lat, lng, id } = item.listing;
		if (!wayTo || lat === null || lng === null) return null;
		return { minutes: waysTo[wayTo.id]?.[id] ?? null, km: distanceKm({ lat, lng }, wayTo) };
	}
	let rows = $derived.by(() => {
		const others = items
			.filter((item) => hasPosition(item) && item !== selectedItem)
			.map((item) => ({ ...item, way: wayFrom(item) }));
		if (order === 'near') {
			return others.sort((a, b) => kmOf.get(a.listing.id)! - kmOf.get(b.listing.id)!);
		}
		if (!orderPlace) return others;
		// Homes without a time come after those with one, by distance.
		return others.sort(
			(a, b) =>
				(a.way?.minutes ?? Infinity) - (b.way?.minutes ?? Infinity) ||
				(a.way?.km ?? 0) - (b.way?.km ?? 0)
		);
	});

	// A selection whose listing has left the view (hidden, filtered out) clears.
	$effect(() => {
		if (selected && !selectedItem) onselect('');
	});

	// A chosen home, or another view or filter, is looked at: the map stops following.
	$effect(() => {
		if (selected) untrack(() => near.unfollow());
	});
	let followedKey = untrack(() => fitKey);
	$effect(() => {
		if (fitKey === followedKey) return;
		followedKey = fitKey;
		untrack(() => near.unfollow());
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

	let travelRows = $derived(
		travel.id === selectedItem?.listing.id ? (travel.value?.rows ?? []) : []
	);
	/** The way from the chosen home to each place, the way the member travels. */
	let placeNotes = $derived(
		Object.fromEntries(
			travelRows.map(({ place, minutes }) => [
				place.id,
				travelBy(minutes[commute.commute_mode], commute.commute_mode)
			])
		)
	);
	/** The low sheet's one line of travel times: the commute's places. */
	let shortWays = $derived.by(() => {
		const stops = commuteStops(travelRows, commute).filter((stop) => stop.minutes !== undefined);
		if (stops.length === 0) return '';
		const named = stops.slice(0, 3).map((stop) => `${stop.name} ${travelText(stop.minutes)}`);
		if (stops.length > 3) named.push(m.map_places_more({ count: stops.length - 3 }));
		return named.join(' · ');
	});

	let hoverId = $state('');
	let breakdownFor = $state('');
	let map: { fitAll: () => void; showPlaces: (ids: string[]) => void } | undefined = $state();

	// On a phone the sheet opens low, so the home is seen among the places, and
	// unfolds to the whole tag. Another home starts low again.
	let expandedFor = $state('');
	let expanded = $derived(!wide && expandedFor !== '' && expandedFor === selected);
	let toolsWidth = $state(0);
	let toolsHeight = $state(0);
	let barHeight = $state(0);
	let peekHeight = $state(0);
	let panelHeight = $state(0);
	let noteHeight = $state(0);
	/** What the low sheet covers: the map stays put behind the unfolded one. */
	let coverBottom = $derived(
		wide
			? 0
			: (selectedItem
					? (barHeight || 46) + (peekHeight || 100) + 6 + (nearNote ? noteHeight : 0)
					: panelHeight) + 8
	);

	function onWindowKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (event.key !== 'Escape') return;
		if (target?.closest('input, select, textarea, [role="dialog"]')) return;
		// The last thing opened goes first.
		if (placesOpen) closePlaces();
		else if (expanded) expandedFor = '';
		else if (placeId) placeId = '';
		else if (selected) onselect('');
	}

	// The grip: a swipe up unfolds the sheet, one down folds it and then puts it away.
	let swipeFrom: number | null = null;
	function gripDown(event: PointerEvent) {
		swipeFrom = event.clientY;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}
	function gripUp(event: PointerEvent) {
		const moved = swipeFrom === null ? 0 : event.clientY - swipeFrom;
		swipeFrom = null;
		if (moved < -40) expandedFor = selected;
		else if (moved > 40 && expanded) expandedFor = '';
		else if (moved > 40) onselect('');
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<!-- A home in the column or the sheet, with how far it is when that is known. -->
{#snippet row({ listing, result, verdict }: FeedItem, way: ReturnType<typeof wayFrom>)}
	{@const km = kmOf.get(listing.id)}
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
			onclick={(event) => choose(listing.id, event.currentTarget)}
		>
			<span class="row-score">{result.score}</span>
			<span class="row-name">{listingName(listing)}</span>
			<span class="row-facts">
				{#if km !== undefined}
					<span class="away">{awayText(km)}</span> ·
				{/if}
				{facts(listing)}
			</span>
			{#if way && wayTo}
				<span class="row-facts row-way">
					{m.map_row_way({
						name: shortName(wayTo.name),
						time:
							travelBy(way.minutes, commute.commute_mode) ||
							m.map_straight({ km: formatNumber(Math.round(way.km * 10) / 10) })
					})}
				</span>
			{/if}
		</button>
	</li>
{/snippet}

<div class="map-view">
	<div class="map-frame">
		<div class="map-canvas" class:behind={expanded}>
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
				followLeft={nearWidth}
				tools={{ width: toolsWidth, height: toolsHeight + 8 }}
				label={mapLabel}
				bind:placeId
				{placeNotes}
				me={near.fix}
				{follow}
				onunfollow={() => near.unfollow()}
				{onselect}
				onhover={(id: string) => (hoverId = id)}
				onplaces={(ids: string[]) => {
					inView = ids;
					mapSeen = true;
				}}
			/>
			<div class="map-tools" bind:clientWidth={toolsWidth} bind:clientHeight={toolsHeight}>
				<button
					type="button"
					bind:this={fitButton}
					onclick={() => {
						near.unfollow();
						map?.fitAll();
					}}
				>
					{m.map_fit_all()}
				</button>
				{#if ownPlaces.length > 0}
					<button
						type="button"
						bind:this={placesButton}
						aria-expanded={placesOpen}
						aria-controls="map-places"
						onclick={() => (placesOpen = !placesOpen)}
					>
						{m.map_places()}
					</button>
				{:else}
					<a class="tool" href={resolve('/(app)/search/places')}>{m.map_place_add()}</a>
				{/if}
				<!-- Away while "Near me" is on: the map is about the surroundings then. -->
				{#if outside.length > 0 && !near.on}
					<button type="button" class="outside" onclick={showOutside}>
						{outside.length <= 2
							? m.map_outside_one({
									name: outside.map((place) => place.properties.label).join(', ')
								})
							: m.map_outside({ count: outside.length })}
					</button>
				{/if}
				{#if placesOpen}
					<div class="places" id="map-places">
						<ul>
							{#each ownPlaces as place (place.id)}
								<li>
									<button
										type="button"
										aria-pressed={placeId === place.id}
										onclick={() => showPlace(place.id)}
									>
										<PlaceSymbol category={place.category} />
										<span class="places-name">{place.name}</span>
										{#if placeNotes[place.id]}
											<span class="places-way">{placeNotes[place.id]}</span>
										{/if}
									</button>
								</li>
							{/each}
						</ul>
						<a class="tap" href={resolve('/(app)/search/places')}>{m.map_places_edit()}</a>
					</div>
				{/if}
			</div>
			<!-- At the bottom, above the sheet: within reach of a thumb. -->
			<button
				type="button"
				class="near"
				class:on={near.on}
				style:bottom="calc({coverBottom}px + 0.5rem)"
				bind:this={nearButton}
				bind:offsetWidth={nearWidth}
				aria-pressed={lookingAway ? undefined : near.following}
				onclick={toggleNear}
			>
				<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
					<circle cx="8" cy="8" r="4.5" />
					<path d="M8 1v3M8 12v3M1 8h3M12 8h3" />
				</svg>
				{lookingAway ? m.map_near_show() : m.map_near()}
			</button>
			<p class="visually-hidden" role="status">{placeSaid}</p>
		</div>

		<aside
			class="map-panel"
			class:open={Boolean(selectedItem)}
			aria-label={selectedItem ? m.map_selected() : undefined}
			bind:clientHeight={panelHeight}
		>
			<div class="near-status" bind:clientHeight={noteHeight}>
				<p class="visually-hidden" role="status">{nearSaid}</p>
				{#if nearNote}
					<div class="near-note">
						<p aria-hidden="true">{nearNote}</p>
						{#if near.problem}
							<button
								type="button"
								class="link"
								aria-label={m.map_near_close()}
								onclick={() => {
									near.problem = null;
									nearButton?.focus();
								}}
							>
								{m.map_close()}
							</button>
						{/if}
					</div>
				{/if}
			</div>
			{#if selectedItem}
				<div class="sheet-card">
					<div class="sheet-bar" bind:clientHeight={barHeight}>
						{#if !wide}
							<button
								type="button"
								class="link close"
								aria-expanded={expanded}
								onclick={() => (expandedFor = expanded ? '' : selected)}
							>
								{expanded ? m.map_sheet_less() : m.map_sheet_more()}
							</button>
						{/if}
						<!-- Swiped up or down; the buttons beside it do the same. -->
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
					{#if wide || expanded}
						{@const km = kmOf.get(selectedItem.listing.id)}
						{#if km !== undefined}
							<p class="sheet-away">{awayText(km)}</p>
						{/if}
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
									<TravelTimes travel={travel.value} compact {commute} onplace={showPlace} />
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
					{:else}
						{@const { listing, result } = selectedItem}
						<div class="peek" bind:clientHeight={peekHeight}>
							<span class="peek-score">
								<span class="visually-hidden">{m.listing_box_score()}</span>
								{result.score}
							</span>
							<h2 class="peek-name">
								<a bind:this={peekLink} href={resolve('/(app)/listings/[id]', { id: listing.id })}>
									{listingName(listing)}
								</a>
							</h2>
							<p class="peek-facts">
								{#if kmOf.has(listing.id)}
									<span class="away">{awayText(kmOf.get(listing.id)!)}</span> ·
								{/if}
								{facts(listing)}
							</p>
							{#if places.length > 0}
								{#if travel.id !== listing.id || (!travel.value && !travel.failed)}
									<p class="peek-ways muted" role="status">{m.travel_loading()}</p>
								{:else if travel.failed}
									<p class="peek-ways" role="alert">
										{m.travel_failed()}
										<button type="button" class="link" onclick={retryTravel}>
											{m.autosave_retry()}
										</button>
									</p>
								{:else if shortWays}
									<p class="peek-ways">
										{travelModeLabel[commute.commute_mode]()}: {shortWays}
									</p>
								{/if}
							{/if}
						</div>
					{/if}
				</div>
			{:else if !wide && byDistance.length > 0}
				<div class="near-sheet">
					<!-- A note above says what the list starts with. -->
					<h2 class:visually-hidden={nearNote}>{m.map_near_list()}</h2>
					<!-- With no home close, one row leaves the map room to show the way there. -->
					<ul class="near-rows" class:one={far}>
						{#each byDistance as item (item.listing.id)}
							{@render row(item, null)}
						{/each}
					</ul>
				</div>
			{:else}
				<p class="sheet-summary" role="status">
					{m.map_on_map({ count: pins.features.length })}
				</p>
			{/if}

			{#if rows.length > 0}
				<div class="rows-head">
					<h2>{m.map_more()}</h2>
					{#if ownPlaces.length > 0 || here}
						<label>
							<span>{m.map_order()}</span>
							<select value={order} onchange={(e) => (chosenOrder = e.currentTarget.value)}>
								<option value="">{m.map_order_score()}</option>
								{#if here}
									<option value="near">{m.map_order_near()}</option>
								{/if}
								{#each ownPlaces as place (place.id)}
									<option value={place.id}>
										{m.map_order_place({ name: shortName(place.name) })}
									</option>
								{/each}
							</select>
						</label>
					{/if}
				</div>
				<ul class="map-rows">
					{#each rows as item (item.listing.id)}
						{@render row(item, item.way)}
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

	/* Phone: the map fills the screen under the top bar, the views and the search,
	   down to the tabs, and the sheet sits on it. */
	.map-frame {
		position: relative;
		height: calc(100dvh - 8.5rem - var(--app-tabs-height) - var(--tab-bar-height));
		min-height: 24rem;
	}

	.map-canvas {
		position: absolute;
		inset: 0;
		container-type: inline-size;
	}

	.map-tools {
		position: absolute;
		top: 0.5rem;
		left: 0.5rem;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		/* Beside the folded credits. */
		max-width: calc(100% - 4.25rem);
		/* Between the buttons the map still takes taps. */
		pointer-events: none;
	}

	/* On a phone the credits open across the top: the buttons make way. */
	@media (max-width: 63.99rem) {
		.map-canvas:has(:global(.maplibregl-compact-show)) .map-tools {
			top: 6.5rem;
		}
	}

	/* Behind an unfolded sheet the map's own buttons are out of reach. */
	.map-canvas.behind .map-tools,
	.map-canvas.behind .near,
	.map-canvas.behind :global(.maplibregl-control-container) {
		visibility: hidden;
	}

	.map-tools > button,
	.map-tools .tool,
	.near {
		pointer-events: auto;
		min-height: 2.75rem;
		padding: 0.3rem 0.7rem;
		background: var(--color-surface);
		color: var(--color-accent);
		border: 1px solid var(--color-keyline);
		font-size: 0.9rem;
	}

	.map-tools .tool {
		display: inline-flex;
		align-items: center;
		border-radius: var(--radius);
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-decoration: none;
	}

	@media (hover: hover) {
		.map-tools button:hover,
		.map-tools .tool:hover,
		.near:hover {
			background: color-mix(in srgb, var(--color-keyline) 10%, var(--color-surface));
		}
	}

	.near {
		position: absolute;
		left: 0.5rem;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		transition: bottom 240ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	/* Filled while "Near me" is on. */
	.near.on {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	.near .icon {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
	}

	.map-tools .outside {
		text-align: left;
		text-transform: none;
		letter-spacing: normal;
	}

	/* The own places as a list: for the keyboard, and to find one in a crowd. */
	.places {
		position: absolute;
		top: calc(100% + 0.4rem);
		left: 0;
		z-index: 1;
		pointer-events: auto;
		width: min(20rem, 100cqi - 1rem);
		padding: 0.3rem 0.7rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.places ul {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 12rem;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.places li button {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		min-height: 2.75rem;
		padding: 0.2rem 0;
		background: none;
		border: none;
		border-bottom: 1px solid var(--color-border);
		border-radius: 0;
		color: var(--color-text);
		font-size: 0.95rem;
		font-weight: 400;
		text-align: left;
		text-transform: none;
		letter-spacing: normal;
	}

	.places li button[aria-pressed='true'] .places-name {
		font-weight: 700;
	}

	.places-name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.places-way {
		color: var(--color-muted);
		font-size: 0.875rem;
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
		max-height: calc(100dvh - 12.5rem - var(--app-tabs-height) - var(--tab-bar-height));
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

	.peek {
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		column-gap: 0.75rem;
		padding: 0 0.5rem 0.4rem;
	}

	.peek-score {
		grid-row: span 2;
		align-self: center;
		font-family: var(--font-carbon);
		font-weight: 700;
		font-size: 1.75rem;
		color: var(--color-carbon);
	}

	.peek-name {
		margin: 0;
		font-size: 1.05rem;
		line-height: 1.25;
	}

	/* The score, the street and the facts are one target that opens the home. */
	.peek-name a::after {
		content: '';
		position: absolute;
		inset: 0 0 auto;
		height: 2.75rem;
	}

	.peek-name a {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.peek p {
		margin: 0;
		font-size: 0.9rem;
	}

	.peek-facts {
		color: var(--color-muted);
	}

	.peek .peek-ways {
		grid-column: 1 / -1;
		margin-top: 0.3rem;
		padding-top: 0.3rem;
		border-top: 1px solid var(--color-border);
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

	.rows-head,
	.map-rows {
		display: none;
	}

	.map-rows,
	.near-rows {
		gap: 0.35rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	/* The nearest homes in the phone's sheet: a few in sight, the rest by scrolling. */
	.near-sheet {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		padding: 0.4rem;
	}

	.near-sheet h2 {
		margin: 0 0 0.35rem;
		font-size: 0.85rem;
		letter-spacing: 0.08em;
		color: var(--color-muted);
	}

	.near-rows {
		display: grid;
		max-height: min(8.5rem, 26dvh);
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.near-rows.one {
		max-height: min(4.75rem, 26dvh);
	}

	.near-note {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.35rem;
		padding: 0.4rem 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		font-size: 0.9rem;
	}

	.near-note p {
		margin: 0;
	}

	.near-note button {
		min-width: 2.75rem;
		min-height: 2.75rem;
		flex: none;
	}

	/* The note's height with its margin, for what the sheet covers. */
	.near-status {
		display: flow-root;
	}

	.sheet-away {
		margin: 0 0 0.35rem;
		padding: 0 0.5rem;
		font-weight: 700;
		font-size: 0.9rem;
	}

	.away {
		color: var(--color-text);
		font-weight: 700;
	}

	.map-rows button,
	.near-rows button {
		display: grid;
		grid-template-columns: 3rem minmax(0, 1fr);
		grid-template-areas: 'score name' 'score facts' 'score way';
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
		.map-rows button:hover,
		.near-rows button:hover {
			border-color: var(--color-keyline);
			background: color-mix(in srgb, var(--color-keyline) 8%, var(--color-surface));
		}
	}

	.map-rows button.strong,
	.near-rows button.strong {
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

	.row-way {
		grid-area: way;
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

		.rows-head {
			display: flex;
			flex-wrap: wrap;
			align-items: end;
			justify-content: space-between;
			gap: 0.4rem 1rem;
			margin: 1rem 0 0.4rem;
			padding-bottom: 0.4rem;
			border-bottom: 1px dashed var(--color-keyline);
		}

		.rows-head h2 {
			margin: 0;
			font-size: 1rem;
			letter-spacing: 0.1em;
			color: var(--color-muted);
		}

		.rows-head label {
			display: flex;
			align-items: center;
			gap: 0.5rem;
			margin: 0;
			font-size: 0.875rem;
		}

		.rows-head select {
			width: auto;
			max-width: 12rem;
		}

		.map-rows {
			display: grid;
		}

		.sheet-summary {
			margin-bottom: 0;
		}

		.show-list {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.near {
			transition: none;
		}

		.sheet-card {
			animation: none;
		}
	}
</style>
