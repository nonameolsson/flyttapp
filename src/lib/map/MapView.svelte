<script lang="ts">
	// The feed as a map (spec 7.8): the listings the list would show, as pins,
	// with the selected listing's key tag in a bottom sheet on the phone and in
	// a right-hand column on a wide screen. Loaded only when the map is chosen.
	import { onMount, tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { StatusTold } from '#lib/listings/listing-changes.ts';
	import type { FeedItem, FeedView } from '#lib/listings/feed.ts';
	import { formatNumber, formatUntil, listingName } from '#lib/listings/labels.ts';
	import ListingTag from '#lib/listings/ListingTag.svelte';
	import {
		commutePlaces,
		commuteStops,
		type CommuteSettings,
		type TravelRow
	} from '#lib/places.ts';
	import { travelBy, travelModeLabel, travelText } from '#lib/places/labels.ts';
	import PlaceSymbol from '#lib/places/PlaceSymbol.svelte';
	import OutsideMaps from '#lib/map/OutsideMaps.svelte';
	import TravelTimes from '#lib/places/TravelTimes.svelte';
	import { distanceKm } from '#lib/scoring.ts';
	import { draggableSheet } from '#lib/sheet/drag.ts';
	import Grip from '#lib/sheet/Grip.svelte';
	import type { PlaceCategory } from '#lib/supabase/database.types.ts';
	import CameraView from '#lib/camera/CameraView.svelte';
	import { canLook } from '#lib/camera/sight.svelte.ts';
	import ListingMap from './ListingMap.svelte';
	import { detectPlatform, type Os } from '#lib/device.ts';
	import { statusText } from '#lib/listings/labels.ts';
	import { lettingOf } from '#lib/letting.ts';
	import { NearMe } from './near-me.svelte.ts';
	import {
		distanceFrom,
		followSpots,
		isFar,
		nearestFirst,
		OUTSIDE_KM,
		roundedDistance,
		tooInexact,
		WALK_KM,
		walkMinutes
	} from './near.ts';
	import {
		countWithoutPosition,
		hasPosition,
		pinFeatures,
		placeFeatures,
		shortName,
		walkingDirectionsUrl
	} from './pins.ts';

	type Props = {
		/** The listings the list would show, best score first. */
		items: FeedItem[];
		/** How many homes of the view the filters leave out. */
		leftOut: number;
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
		onselect: (id: string) => void;
		onlist: () => void;
		onmissing: () => void;
		onsaved: (item: FeedItem) => void;
		onstatus: (told: StatusTold) => void;
		onhidden: (item: FeedItem) => void;
		onshown: (item: FeedItem) => void;
		/** A save or hide was taken back. */
		onfailed: (id: string) => void;
	};

	let {
		items,
		leftOut,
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
		onselect,
		onlist,
		onmissing,
		onsaved,
		onstatus,
		onhidden,
		onshown,
		onfailed
	}: Props = $props();

	// A wide screen has the column; a narrow one has the sheet, at the bottom or,
	// on a phone held sideways, at the left.
	let wide = $state(false);
	let side = $state(false);
	/** A low screen has room for one home in the list, not two. */
	let short = $state(false);
	/** Text set large, where a row is several times as tall. */
	let large = $state(false);
	let os = $state<Os>('desktop');
	/** A phone that has a camera and says how it is held. */
	let withCamera = $state(false);
	let camera: { open: () => void } | undefined = $state();
	onMount(() => {
		os = detectPlatform(navigator.userAgent, navigator.maxTouchPoints).os;
		withCamera = (os === 'ios' || os === 'android') && canLook();
		large = parseFloat(getComputedStyle(document.documentElement).fontSize) >= 20;
		const queries = [
			'(min-width: 64rem)',
			'(orientation: landscape) and (max-height: 32rem) and (max-width: 63.99rem)',
			'(max-height: 40rem)'
		].map((query) => matchMedia(query));
		const update = () => ([wide, side, short] = queries.map((query) => query.matches));
		update();
		for (const query of queries) query.addEventListener('change', update);
		return () => {
			for (const query of queries) query.removeEventListener('change', update);
		};
	});
	let onPhone = $derived(os === 'ios' || os === 'android');

	// "Near me" (issue #194): the position stays here in the browser.
	const near = new NearMe();
	onMount(() => {
		near.resume();
		return () => near.leave();
	});
	/** The position, when it is exact enough to measure from. */
	let here = $derived(near.fix && !tooInexact(near.fix) ? near.fix : null);
	let measured = $derived(here ? nearestFirst(items, here) : []);
	/** So far from every home that the member is planning from somewhere else. */
	let elsewhere = $derived(measured.length > 0 && measured[0].km > OUTSIDE_KM);
	let byDistance = $derived(elsewhere ? [] : measured);
	let kmOf = $derived(new Map(byDistance.map(({ listing, km }) => [listing.id, km])));
	let nearest = $derived(byDistance[0]);
	// What was said last, so a step either way at the line changes nothing.
	let farBefore: boolean | null = null;
	let farAway = $derived.by(() => {
		farBefore = nearest ? isFar(farBefore, nearest.km) : null;
		return farBefore === true;
	});
	/** No home is close: the list says so, and the map keeps the nearest in view. */
	let far = $derived(!selected && farAway);
	/** On, but the map looks elsewhere: the button then brings it back. */
	let lookingAway = $derived(near.on && !near.following);
	/** Waiting for a position, or for a better one on a phone. */
	let busy = $derived(
		near.asking || Boolean(onPhone && near.on && near.fix && tooInexact(near.fix))
	);
	let nearButton: HTMLButtonElement | undefined = $state();
	let nearWidth = $state(0);
	let peekLink: HTMLAnchorElement | undefined = $state();

	/** A distance as it is, whatever the position may be off by. */
	function plainDistance(km: number): string {
		const { unit, value } = roundedDistance(km);
		return unit === 'm'
			? m.map_distance_m({ value: formatNumber(value) })
			: m.map_distance_km({ value: formatNumber(value) });
	}
	/** How far a home is, as sure as the position allows, in the given words. */
	function howFar(km: number, words: (input: { distance: string }) => string): string {
		const said = distanceFrom(km, near.fix?.accuracy ?? 0);
		if (said.close) return m.map_near_close_to();
		const value = formatNumber(said.value);
		const distance = said.unit === 'm' ? m.map_distance_m({ value }) : m.map_distance_km({ value });
		return words({ distance: said.about ? m.map_near_about({ distance }) : distance });
	}
	/** Under the list's "as the crow flies", and on its own. */
	const awayText = (km: number) => howFar(km, m.map_away);
	const straightText = (km: number) => howFar(km, m.map_away_straight);

	// The order before "Near me" put the homes by distance, to put it back.
	let orderBefore = '';

	function toggleNear() {
		const wasOn = near.on;
		const wasFollowing = near.following;
		if (!wasOn) {
			map?.rememberView();
			orderBefore = chosenOrder;
		}
		near.toggle();
		if (near.following) {
			// The chosen home stays: the map then shows both.
			chosenOrder = 'near';
			placeId = '';
			placesOpen = false;
		} else afterNearOff(wasFollowing);
	}

	async function nearOff() {
		const wasFollowing = near.following;
		near.stop();
		afterNearOff(wasFollowing);
		// Once the grown list has gone the button can take focus.
		await tick();
		nearButton?.focus();
	}

	/** Puts the order back and, if the map was still following, the view. */
	function afterNearOff(wasFollowing: boolean) {
		chosenOrder = orderBefore;
		heldIds = null;
		listOpen = false;
		if (wasFollowing) map?.restoreView();
	}

	// The list holds its order while it is touched, so that a row does not move
	// away from under the thumb as the member walks. The distances still change.
	const HOLD_MS = 4000;
	let heldIds = $state<string[] | null>(null);
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	function hold() {
		heldIds ??= byDistance.map(({ listing }) => listing.id);
		clearTimeout(holdTimer);
		holdTimer = setTimeout(() => (heldIds = null), HOLD_MS);
	}
	onMount(() => () => clearTimeout(holdTimer));
	function holdsOrder(node: HTMLElement) {
		const events = ['pointerdown', 'pointermove', 'scroll', 'focusin'];
		for (const event of events) node.addEventListener(event, hold, { passive: true });
		return () => {
			for (const event of events) node.removeEventListener(event, hold);
		};
	}
	let nearRows = $derived.by(() => {
		if (!heldIds) return byDistance;
		const at = (id: string) => {
			const index = heldIds!.indexOf(id);
			return index < 0 ? heldIds!.length : index;
		};
		return [...byDistance].sort((a, b) => at(a.listing.id) - at(b.listing.id));
	});

	// A home chosen in the list beside the phone's map, which goes away with
	// that and comes back where it was.
	let nearList: HTMLUListElement | undefined = $state();
	let returnTo: { id: string; scroll: number } | null = null;
	let lastId = $state('');

	async function choose(id: string, row: HTMLElement) {
		const list = row.closest('.near-rows');
		if (list) returnTo = { id, scroll: list.scrollTop };
		onselect(id);
		if (!list) return;
		await tick();
		peekLink?.focus({ preventScroll: true });
	}

	$effect(() => {
		if (selected || !returnTo) return;
		const back = returnTo;
		returnTo = null;
		untrack(() => {
			lastId = back.id;
			void tick().then(() => {
				if (!nearList) return;
				nearList.scrollTop = back.scroll;
				const row = nearList.querySelector<HTMLElement>(`[data-id="${CSS.escape(back.id)}"]`);
				row?.focus({ preventScroll: true });
				row?.scrollIntoView({ block: 'nearest' });
			});
		});
	});

	/** Little room: one line heads the list, and a tall sheet takes all of the map. */
	let tight = $derived(short || large || side);
	/** The list beside the phone's map, grown tall. */
	let listOpen = $state(false);

	// The low list ends between two rows: two of them, or one where there is
	// little room or nothing close.
	let innerWidth = $state(0);
	$effect(() => {
		void [nearRows, far, tight, listOpen, innerWidth];
		if (!nearList) return;
		const rows = nearList.querySelectorAll<HTMLElement>(':scope > li[data-home]');
		const last = rows[Math.min(far || tight ? 1 : 2, rows.length) - 1];
		if (!last) return;
		const list = nearList;
		// Also when a row gets its height later, as its font arrives.
		const sizes = new ResizeObserver(() => {
			const height = last.offsetTop + last.offsetHeight - rows[0].offsetTop;
			list.style.setProperty('--near-low', `${height}px`);
		});
		for (const row of rows) sizes.observe(row);
		return () => sizes.disconnect();
	});

	/** What "Near me" has to say; '' for nothing. That nothing is close is the list's heading. */
	let nearNote = $derived.by(() => {
		if (near.problem === 'denied') {
			const steps =
				os === 'ios'
					? m.map_near_denied_ios()
					: os === 'android'
						? m.map_near_denied_android()
						: m.map_near_denied_computer();
			return `${near.stillDenied ? m.map_near_still() : m.map_near_denied()} ${steps}`;
		}
		if (near.problem === 'unavailable') return m.map_near_unavailable();
		if (near.asking) return m.map_near_asking();
		if (near.fix && tooInexact(near.fix)) {
			const distance = plainDistance(near.fix.accuracy / 1000);
			return onPhone ? m.map_near_inexact({ distance }) : m.map_near_inexact_computer({ distance });
		}
		if (!here || selected) return '';
		if (elsewhere) return m.map_near_outside({ distance: plainDistance(measured[0].km) });
		if (!nearest) return m.map_near_unplaced();
		return '';
	});

	// What a screen reader is told: once for each new message, not for every new
	// distance in the same one.
	let nearMessage = $derived.by(() => {
		if (nearNote) return nearNote;
		if (far && nearest) {
			return m.map_near_far({
				name: listingName(nearest.listing),
				distance: plainDistance(nearest.km)
			});
		}
		return here && !selected ? m.map_near_sorted() : '';
	});
	let nearKind = $derived(
		[
			near.problem,
			near.stillDenied,
			near.asking,
			Boolean(near.fix && tooInexact(near.fix)),
			Boolean(here),
			Boolean(selected),
			elsewhere,
			nearest === undefined,
			far && nearest?.listing.id
		].join()
	);
	let nearSaid = $derived.by(() => {
		void nearKind;
		return untrack(() => nearMessage);
	});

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
	let order = $derived(chosenOrder === 'near' && (!here || elsewhere) ? '' : chosenOrder);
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
			const at = new Map(nearRows.map(({ listing }, index) => [listing.id, index]));
			return others.sort((a, b) => at.get(a.listing.id)! - at.get(b.listing.id)!);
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

	// Another home chosen: the map fits it in, at its own zoom again.
	$effect(() => {
		void selected;
		untrack(() => (near.ownZoom = false));
	});
	/** What the map keeps in view while it follows the member. */
	let follow = $derived.by(() => {
		const fix = near.fix;
		if (!near.following || !fix || elsewhere) return null;
		if (near.ownZoom) {
			return { spots: [[fix.lng, fix.lat] as [number, number]], keepZoom: true };
		}
		const chosen =
			selectedItem && hasPosition(selectedItem)
				? { lat: selectedItem.listing.lat, lng: selectedItem.listing.lng }
				: null;
		const homes = byDistance.map(({ listing, km }) => ({
			lat: listing.lat!,
			lng: listing.lng!,
			km
		}));
		return { spots: followSpots(fix, homes, chosen), keepZoom: false };
	});
	// Another view or filter is looked at: the map stops following.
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
	let map:
		| {
				fitAll: () => void;
				showPlaces: (ids: string[]) => void;
				rememberView: () => void;
				restoreView: () => void;
		  }
		| undefined = $state();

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
	let mapHeight = $state(0);
	let panelWidth = $state(0);
	// The list's low height, which is what it covers also while it is grown tall.
	let lowHeight = $state(0);
	$effect(() => {
		if (!listOpen) lowHeight = panelHeight;
	});
	/** What the low sheet covers: the map stays put behind the unfolded one. */
	let coverBottom = $derived(
		wide || side
			? 0
			: (selectedItem
					? (barHeight || 46) + (peekHeight || 100) + 6 + (nearNote ? noteHeight : 0)
					: listOpen
						? lowHeight
						: panelHeight) + 8
	);
	/** What the sheet covers at the left, on a phone held sideways. */
	let coverLeft = $derived(side ? panelWidth + 8 : 0);

	function onWindowKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (event.key !== 'Escape') return;
		if (target?.closest('input, select, textarea, [role="dialog"]')) return;
		// The last thing opened goes first.
		if (placesOpen) closePlaces();
		else if (listOpen && !selected) listOpen = false;
		else if (expanded) expandedFor = '';
		else if (placeId) placeId = '';
		else if (selected) onselect('');
	}

	/** A finger is moving the sheet: the map's buttons stay until it has come to rest. */
	let sheetMoving = $state(false);
	let focusInSheet = false;
	const homeSheet = draggableSheet({
		enabled: () => !wide,
		tall: () => expanded,
		setTall: (tall) => (expandedFor = tall ? selected : ''),
		// The bar and what is always shown, with the card's edge.
		low: () => (barHeight || 46) + (peekHeight || 100) + 8,
		onclose: () => onselect(''),
		onmoving: (moving) => {
			sheetMoving = moving;
			const focused = document.activeElement;
			if (moving) focusInSheet = focused?.closest('.sheet-card') != null;
			// What had the focus was folded away.
			else if (focusInSheet && focused === document.body) {
				peekLink?.focus({ preventScroll: true });
			}
		}
	});
	const listSheet = draggableSheet({
		enabled: () => !wide,
		tall: () => listOpen,
		setTall: (tall) => (listOpen = tall),
		growsFirst: true,
		onmoving: (moving) => (sheetMoving = moving)
	});

	/** The map reaches down to the tabs, however much there is above it: search chips, a notice. */
	function fitted(frame: HTMLElement) {
		const main = frame.closest('main');
		const fit = () =>
			frame.style.setProperty('--map-top', `${frame.getBoundingClientRect().top + scrollY}px`);
		fit();
		if (!main) return;
		const above = new ResizeObserver(fit);
		// Whatever grows above it makes the page taller.
		above.observe(main);
		return () => above.disconnect();
	}
</script>

<svelte:window onkeydown={onWindowKeydown} bind:innerWidth />

<!-- "Near me": among the top buttons on a wide or sideways screen, otherwise at
     the bottom above the sheet, within reach of a thumb. -->
{#snippet nearToggle(floating: boolean)}
	<button
		type="button"
		class="near"
		class:floating
		class:on={near.on && !lookingAway}
		class:away={lookingAway}
		style:bottom={floating ? `calc(${coverBottom}px + 0.5rem)` : null}
		bind:this={nearButton}
		bind:offsetWidth={nearWidth}
		aria-pressed={lookingAway ? undefined : near.following}
		aria-busy={busy || undefined}
		onclick={toggleNear}
	>
		<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
			<circle cx="8" cy="8" r="4.5" />
			<circle class="dot" cx="8" cy="8" r="2" />
			<path d="M8 1v3M8 12v3M1 8h3M12 8h3" />
		</svg>
		<span class="near-text">
			{lookingAway ? m.map_near_show() : busy ? m.map_near_busy() : m.map_near()}
		</span>
		{#if lookingAway}<span class="visually-hidden">, {m.map_near_on()}</span>{/if}
	</button>
{/snippet}

<!-- The homes around, over the camera's picture. Beside "Near me", which it goes with. -->
{#snippet cameraButton(floating: boolean)}
	<button
		type="button"
		class="near"
		class:floating
		style:bottom={floating ? `calc(${coverBottom}px + 0.5rem)` : null}
		style:left={floating ? `calc(${nearWidth}px + 0.9rem)` : null}
		aria-label={m.camera_open_label()}
		onclick={() => camera?.open()}
	>
		<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
			<path d="M1.5 4.5h3l1-1.8h5l1 1.8h3v8.8h-13z" />
			<circle cx="8" cy="8.6" r="2.4" />
		</svg>
		<span class="near-text">{m.camera_open()}</span>
	</button>
{/snippet}

{#snippet turnOff()}
	<button
		type="button"
		class="link close"
		data-sheet-close
		aria-label={m.map_near_off_label()}
		onclick={nearOff}
	>
		{m.map_near_off()}
	</button>
{/snippet}

<!-- The walk to a home from where the member stands. -->
{#snippet wayThere(listing: FeedItem['listing'], km: number)}
	{#if km <= WALK_KM}
		<span>{m.map_near_walk({ minutes: walkMinutes(km) })} ·</span>
	{/if}
	{#if listing.lat !== null && listing.lng !== null}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- an outside site -->
		<a
			class="tap"
			href={walkingDirectionsUrl({ ...listing, lat: listing.lat, lng: listing.lng })}
			target="_blank"
			rel="noopener noreferrer"
		>
			{m.map_near_directions()} ↗
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/if}
{/snippet}

<!-- A home in the column or the sheet, with how far it is when that is known. -->
{#snippet row(
	{ listing, result, verdict, isNew, fromAlert, closesSoon }: FeedItem,
	way: ReturnType<typeof wayFrom>
)}
	{@const km = kmOf.get(listing.id)}
	<li
		data-home
		class:last={lastId === listing.id}
		class:hovered={hoverId === listing.id}
		onmouseenter={() => (hoverId = listing.id)}
		onmouseleave={() => (hoverId = '')}
	>
		<button
			type="button"
			data-id={listing.id}
			class:strong={verdict === 'strong_match' && !listing.warned}
			onfocus={() => (hoverId = listing.id)}
			onblur={() => (hoverId = '')}
			onclick={(event) => choose(listing.id, event.currentTarget)}
		>
			<span class="row-score">
				<span class="visually-hidden">{m.listing_box_score()}</span>
				{result.score}
			</span>
			<span class="row-name">{listingName(listing)}</span>
			<span class="row-facts">
				<!-- Where the home stands for the household, before anything about it. -->
				{#if listing.status !== 'new'}
					<span class="row-mark">
						{statusText(
							listing.status,
							lettingOf(
								listing.contract_type,
								listing.sources.map((s) => s.source)
							) === 'queue'
						)}
					</span>
				{:else if isNew}
					<span class="row-mark new">{m.listing_new()}</span>
				{/if}
				<!-- A warning takes the praise's place (spec 7.9). -->
				{#if listing.warned}
					<span class="row-mark warn">{m.warning_title()}</span>
				{:else if verdict === 'strong_match' && (order || isNew || fromAlert)}
					<!-- By score every home at the top is one, so only new ones say it, as in the list. -->
					<span class="row-mark good">{m.listing_strong_match()}</span>
				{/if}
				{#if closesSoon && listing.closes_at}
					<span class="row-mark warn">
						{(lettingOf(
							listing.contract_type,
							listing.sources.map((s) => s.source)
						) === 'queue'
							? m.listing_register_soon
							: m.listing_closes_soon)({
							when: formatUntil(listing.closes_at, timeZone, now) ?? ''
						})}
					</span>
				{/if}
				{#if lastId === listing.id}
					<span class="visually-hidden">{m.map_near_last()}.</span>
				{/if}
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

<!-- The chosen home's walk and travel times, in a line each. -->
{#snippet ways(listing: FeedItem['listing'])}
	{#if kmOf.has(listing.id)}
		<p class="peek-walk">{@render wayThere(listing, kmOf.get(listing.id)!)}</p>
	{/if}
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
{/snippet}

<div class="map-view">
	<div
		class="map-frame"
		{@attach fitted}
		style:--map-tools="{toolsHeight}px"
		style:--sheet-room="calc({mapHeight - noteHeight}px - 1rem)"
		bind:clientHeight={mapHeight}
	>
		<div
			class="map-canvas"
			class:behind={!sheetMoving && (expanded || (listOpen && !wide && !selected))}
		>
			<ListingMap
				bind:this={map}
				{pins}
				{areas}
				places={placePoints}
				{radiusKm}
				selectedId={selectedItem?.listing.id ?? ''}
				hoverId={hoverId || (far && nearest ? nearest.listing.id : '')}
				{fitKey}
				{coverBottom}
				{coverLeft}
				followLeft={wide || side ? 0 : nearWidth}
				tools={{ width: toolsWidth, height: toolsHeight + 8 }}
				label={mapLabel}
				bind:placeId
				{placeNotes}
				me={near.fix}
				{follow}
				onunfollow={() => near.unfollow()}
				onzoom={() => {
					if (near.following) near.ownZoom = true;
				}}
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
				{#if wide || side}
					{@render nearToggle(false)}
					{#if withCamera}{@render cameraButton(false)}{/if}
				{/if}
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
				<!-- Nor on a map with little height, where the list of places leads there. -->
				{#if outside.length > 0 && !near.on && (wide || side || !tight)}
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
			{#if !wide && !side}
				{@render nearToggle(true)}
				{#if withCamera}{@render cameraButton(true)}{/if}
			{/if}
			<p class="visually-hidden" role="status">{placeSaid}</p>
		</div>

		<aside
			class="map-panel"
			class:open={Boolean(selectedItem)}
			class:tight
			class:grown={expanded || (listOpen && !wide && !selectedItem)}
			aria-label={selectedItem ? m.map_selected() : undefined}
			bind:clientHeight={panelHeight}
			bind:clientWidth={panelWidth}
		>
			<div class="near-status" bind:clientHeight={noteHeight}>
				<p class="visually-hidden" role="status">{nearSaid}</p>
				{#if nearNote}
					<div class="near-note">
						<p aria-hidden="true">{nearNote}</p>
						{#if near.problem || (near.fix && tooInexact(near.fix))}
							<button
								type="button"
								class="link"
								aria-label={near.problem ? m.map_near_close() : m.map_near_off_label()}
								onclick={() => {
									if (!near.problem) return nearOff();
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
				<div class="sheet-card" {@attach homeSheet}>
					<div
						class="sheet-bar"
						class:roomy={large}
						data-sheet-handle
						bind:clientHeight={barHeight}
					>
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
						<Grip tall={expanded} ontoggle={() => (expandedFor = expanded ? '' : selected)} />
						<!-- With large text there is no room: the home's name opens it too. -->
						{#if !wide && !large}
							<a
								class="close tap open-home"
								href={resolve('/(app)/listings/[id]', { id: selectedItem.listing.id })}
							>
								{m.map_near_open()}
							</a>
						{/if}
						<button type="button" class="link close" data-sheet-close onclick={() => onselect('')}>
							{m.map_close()}
						</button>
					</div>
					{#if wide}
						{@const km = kmOf.get(selectedItem.listing.id)}
						{#if km !== undefined}
							<p class="sheet-away">
								{straightText(km)} · {@render wayThere(selectedItem.listing, km)}
							</p>
						{/if}
						<ul class="map-selected">
							{#key selectedItem.listing.id}
								<ListingTag
									item={selectedItem}
									{view}
									{timeZone}
									{now}
									{alertThreshold}
									breakdownOpen={breakdownFor === selectedItem.listing.id}
									ontogglebreakdown={() =>
										(breakdownFor =
											breakdownFor === selectedItem?.listing.id
												? ''
												: (selectedItem?.listing.id ?? ''))}
									onsaved={() => onsaved(selectedItem)}
									{onstatus}
									onhidden={() => onhidden(selectedItem)}
									onshown={() => onshown(selectedItem)}
									{onfailed}
									hideDistance={Boolean(here)}
								/>
							{/key}
						</ul>
					{:else}
						<!-- Always here, so a drag reveals the rest under it and moves nothing. -->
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
									<span class="away">{straightText(kmOf.get(listing.id)!)}</span> ·
								{/if}
								{facts(listing)}
								{#if listing.position_looked_up}
									· {m.listing_position_short()}
								{/if}
							</p>
							{#if !large}{@render ways(listing)}{/if}
						</div>
						{#if expanded}
							<ul class="map-selected">
								{#key selectedItem.listing.id}
									<ListingTag
										item={selectedItem}
										{view}
										{timeZone}
										{now}
										{alertThreshold}
										rest
										breakdownOpen={breakdownFor === selectedItem.listing.id}
										ontogglebreakdown={() =>
											(breakdownFor =
												breakdownFor === selectedItem?.listing.id
													? ''
													: (selectedItem?.listing.id ?? ''))}
										onsaved={() => onsaved(selectedItem)}
										{onstatus}
										onhidden={() => onhidden(selectedItem)}
										onshown={() => onshown(selectedItem)}
										{onfailed}
									/>
								{/key}
							</ul>
							<!-- Large text fills the sheet by itself: these wait until it is unfolded. -->
							{#if large}
								<div class="peek">{@render ways(listing)}</div>
							{/if}
						{/if}
					{/if}
					{#if wide || expanded}
						<div class="sheet-street">
							<OutsideMaps home={selectedItem.listing} streetOnly />
						</div>
					{/if}
					<!-- In the phone's sheet the line above says that they load or failed. -->
					{#if places.length > 0 && (wide || (expanded && travel.id === selected && travel.value))}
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
				</div>
			{:else if !wide && byDistance.length > 0}
				<div class="near-sheet" class:open={listOpen} {@attach listSheet}>
					{#if !tight}
						<div class="sheet-bar" data-sheet-handle>
							<button
								type="button"
								class="link close"
								aria-expanded={listOpen}
								onclick={() => (listOpen = !listOpen)}
							>
								{listOpen ? m.map_near_fewer() : m.map_near_more()}
							</button>
							<Grip tall={listOpen} ontoggle={() => (listOpen = !listOpen)} />
							{@render turnOff()}
						</div>
					{/if}
					<div class="near-head" class:tight data-sheet-handle={tight || undefined}>
						<h2>{far ? m.map_near_far_head() : m.map_near_list()}</h2>
						{#if tight && !large}
							{@render turnOff()}
						{/if}
						{#if tight}
							<!-- No room for the button with words: the grip has its name. -->
							<Grip
								tall={listOpen}
								label={m.map_near_more()}
								ontoggle={() => (listOpen = !listOpen)}
							/>
						{/if}
					</div>
					<ul class="near-rows" bind:this={nearList} {@attach holdsOrder}>
						{#each nearRows as item (item.listing.id)}
							{@render row(item, null)}
						{/each}
						{#if leftOut > 0 || withoutPosition > 0}
							<li class="near-left-out">
								{#if leftOut > 0}
									<span>{m.map_near_filtered({ count: leftOut })}</span>
								{/if}
								{#if withoutPosition > 0}
									<span>{m.map_near_unplaced_count({ count: withoutPosition })}</span>
								{/if}
							</li>
						{/if}
					</ul>
					<!-- With large text the homes come first: there is room for little else. -->
					{#if large}
						{@render turnOff()}
					{/if}
				</div>
			{:else}
				<div class="sheet-summary">
					<span role="status">{m.map_on_map({ count: pins.features.length })}</span>
					{#if withoutPosition > 0 && !wide}
						<button
							type="button"
							class="link"
							aria-label="{m.map_missing_position({
								count: withoutPosition
							})}. {m.map_missing_show()}"
							onclick={onmissing}
						>
							{m.map_missing_position({ count: withoutPosition })}
						</button>
					{/if}
				</div>
			{/if}

			{#if rows.length > 0}
				<div class="rows-head">
					<h2>
						{selectedItem
							? m.map_more()
							: order === 'near'
								? far
									? m.map_near_far_head()
									: m.map_near_list()
								: m.map_rows_all()}
					</h2>
					{#if near.on}
						<button
							type="button"
							class="link"
							aria-label={m.map_near_off_label()}
							onclick={nearOff}
						>
							{m.map_near_off()}
						</button>
					{/if}
					{#if ownPlaces.length > 0 || here}
						<label>
							<span>{m.map_order()}</span>
							<select
								value={order}
								onchange={(e) => (chosenOrder = orderBefore = e.currentTarget.value)}
							>
								<option value="">{m.map_order_score()}</option>
								{#if here && !elsewhere}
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
				<ul class="map-rows" {@attach holdsOrder}>
					{#each rows as item (item.listing.id)}
						{@render row(item, item.way)}
					{/each}
				</ul>
			{/if}
		</aside>
	</div>

	<p class="map-note">
		<!-- On a phone the sheet says it, unless it holds a home or the nearest ones. -->
		{#if withoutPosition > 0 && (wide || selectedItem || byDistance.length > 0)}
			<span>{m.map_missing_position({ count: withoutPosition })}</span>
			<button type="button" class="link" onclick={onmissing}>{m.map_missing_show()}</button>
		{/if}
		<button type="button" class="link show-list" onclick={onlist}>{m.map_show_list()}</button>
	</p>
</div>

{#if withCamera}
	<CameraView bind:this={camera} {items} {os} />
{/if}

<style>
	.map-view {
		margin-bottom: 1rem;
	}

	/* Phone: the map fills the screen under the top bar, the views and the search,
	   down to the tabs, and the sheet sits on it. */
	.map-frame {
		position: relative;
		height: calc(100dvh - var(--map-top, 16.5rem) - var(--tab-bar-height) - 0.5rem);
		/* On a small or sideways screen low enough that the sheet stays above the tabs. */
		min-height: min(24rem, max(18rem, 100dvh - 15rem));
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
	.map-canvas.behind .near.floating,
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

		/* Filled stays filled under the pointer. */
		.map-tools button.near.on:hover,
		.near.floating.on:hover {
			background: var(--color-accent);
		}
	}

	.near {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.near.floating {
		position: absolute;
		left: 0.5rem;
		transition: bottom 240ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	/* Filled while the map follows the member. */
	.near.on {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	/* On, but the map looks elsewhere: ringed, with the sight's middle filled. */
	.near.away {
		border: 2px solid var(--color-accent);
	}

	.near .icon {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
	}

	.near .dot {
		stroke: none;
	}

	.near.on .dot,
	.near.away .dot {
		fill: currentColor;
	}

	/* A narrow map, or large text: the sight alone, still named for those who can't see it. */
	@container (max-width: 17rem) {
		.near {
			justify-content: center;
			min-width: 2.75rem;
		}

		.near-text {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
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
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1rem;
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

	.sheet-summary button {
		position: relative;
		font: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
	}

	/* A finger's height, past the line it stands on. */
	.sheet-summary button::after {
		content: '';
		position: absolute;
		inset: -0.75rem -0.5rem;
	}

	.sheet-card {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		padding: 0 0.4rem 0.4rem;
		/* Only its content's height; more than there is room for scrolls inside the sheet. */
		max-height: calc(100dvh - 12.5rem - var(--app-tabs-height) - var(--tab-bar-height));
		overflow-y: auto;
		/* Scrolling the tag does not carry on into the page behind it. */
		overscroll-behavior: contain;
		animation: sheet-up 240ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	/* With little room the tall sheet covers the map's own buttons, which are hidden then. */
	.tight .sheet-card {
		max-height: var(--sheet-room);
	}

	@keyframes sheet-up {
		from {
			transform: translateY(110%);
		}
	}

	.sheet-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		position: sticky;
		top: 0;
		z-index: 3;
		background: var(--color-surface);
		/* A finger on it drags the sheet. */
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	/* As wide as there is room for. */
	.sheet-bar :global(.sheet-grip) {
		flex: 1 1 3rem;
		width: auto;
		height: 2.75rem;
	}

	/* Large text: the grip has a line of its own above the buttons. */
	.sheet-bar.roomy :global(.sheet-grip) {
		order: -1;
		flex-basis: 100%;
		height: 24px;
	}

	.close {
		min-height: 2.75rem;
		padding: 0 0.5rem;
		font-weight: 700;
		white-space: nowrap;
	}

	.sheet-bar.roomy .close {
		padding: 0;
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

	.sheet-street {
		padding: 0 0.5rem;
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

	/* The nearest homes in the phone's sheet: one or two in sight, the rest by
	   scrolling or by growing the sheet. */
	.near-sheet {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		padding: 0 0.4rem 0.4rem;
	}

	.near-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	/* The grip above the heading; the whole head drags. */
	.near-head.tight {
		position: relative;
		padding-top: 1rem;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	.near-head.tight :global(.sheet-grip) {
		position: absolute;
		inset: 0 0 auto;
		height: 2.75rem;
	}

	.near-head.tight :global(.sheet-grip)::before {
		top: 0.6rem;
	}

	.near-head.tight .close {
		position: relative;
		z-index: 1;
	}

	.near-head.tight h2 {
		margin: 0.35rem 0;
	}

	/* However large the text, the sheet with the list leaves the top buttons and
	   "Near me" free, and scrolls if it has to. */
	@media (max-width: 63.99rem) {
		.map-panel:has(.near-sheet) {
			max-height: calc(100% - var(--map-tools) - 4.5rem);
			overflow-y: auto;
			overscroll-behavior: contain;
			pointer-events: auto;
		}

		.map-panel.tight.grown {
			max-height: calc(100% - 1rem);
		}
	}

	.near-sheet .close {
		white-space: nowrap;
	}

	.near-sheet h2 {
		margin: 0 0 0.35rem;
		font-size: 0.85rem;
		letter-spacing: 0.08em;
		color: var(--color-muted);
	}

	.near-rows {
		position: relative;
		display: grid;
		max-height: var(--near-low, 6.75rem);
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.near-sheet.open .near-rows {
		max-height: 42dvh;
	}

	.tight .near-sheet.open {
		display: flex;
		flex-direction: column;
		max-height: var(--sheet-room);
	}

	.tight .near-sheet.open .near-rows {
		min-height: 0;
		max-height: none;
	}

	/* Under a finger the sheet has a height of its own, and the list fills it. */
	.near-sheet:global([data-dragged]) {
		display: flex;
		flex-direction: column;
	}

	.near-sheet:global([data-dragged]) .near-rows {
		flex: 1;
		min-height: 0;
		max-height: none;
		align-content: start;
	}

	.near-left-out {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 0.75rem;
		padding: 0.3rem 0.5rem;
		font-size: 0.85rem;
		color: var(--color-muted);
	}

	.row-mark {
		display: inline-block;
		margin-right: 0.3rem;
		padding: 0 0.25rem;
		border: 1px solid currentColor;
		border-radius: var(--radius);
		font-family: var(--font-label);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-accent);
	}

	.row-mark.new {
		color: var(--color-action-text);
		background: var(--color-action);
		border-color: var(--color-action);
	}

	.row-mark.warn {
		color: var(--color-error);
	}

	.row-mark.good {
		color: var(--color-success);
	}

	/* The home last opened from this list. */
	.near-rows li.last button {
		border-color: var(--color-keyline);
		background: color-mix(in srgb, var(--color-keyline) 8%, var(--color-surface));
	}

	.open-home {
		display: inline-flex;
		align-items: center;
		margin-left: auto;
	}

	.peek-walk {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.35rem;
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
	/* A phone held sideways: the sheet stands at the left, under the buttons. */
	@media (orientation: landscape) and (max-height: 32rem) and (max-width: 63.99rem) {
		.map-panel {
			inset: auto auto 0.5rem 0.5rem;
			width: min(19rem, 48%);
			max-height: calc(100% - var(--map-tools) - 1.25rem);
			overflow-y: auto;
			overscroll-behavior: contain;
			pointer-events: auto;
		}

		.map-panel.grown {
			max-height: calc(100% - 1rem);
		}
	}

	@media (orientation: portrait) and (max-width: 39.99rem) {
		.map-frame {
			min-height: 15rem;
		}

		.sheet-card {
			/* As much of the map stays in sight above the sheet, however low it is. */
			max-height: max(
				11rem,
				calc(100dvh - var(--map-top, 16.5rem) - var(--tab-bar-height) - 4.5rem)
			);
		}

		.tight .sheet-card {
			max-height: var(--sheet-room);
		}
	}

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

		.sheet-bar :global(.sheet-grip) {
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
