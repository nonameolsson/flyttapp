<script lang="ts">
	// The map itself (spec 7.8): the feed's pins on OpenFreeMap's vector tiles,
	// recoloured to the app's scheme. MapLibre is loaded here and nowhere else,
	// and only when the map is on screen.
	import { onMount, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import type {
		ExpressionSpecification,
		GeoJSONSource,
		Map as MapLibreMap,
		MapMouseEvent
	} from 'maplibre-gl';
	import { atRest } from '#lib/motion/at-rest.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		areaFeatures,
		boundsOf,
		circleRing,
		fitBounds,
		NEAR_PLACE_KM,
		placesNearPins,
		type Bounds,
		type PinCollection,
		type PlaceFeature
	} from './pins.ts';
	import { arrangePlaces, LINE_FROM, type TagBox } from './place-marks.ts';
	import type { Fix } from './near.ts';
	import { drawPinImage, parsePinImageName } from './pin-image.ts';
	import { mapPalette, readTokens, restyle, type StyleLayer } from './style.ts';

	type Props = {
		pins: PinCollection;
		areas: { id: string; name: string; center: { lat: number; lng: number } }[];
		/** The search radius drawn around each area's center. */
		radiusKm: number;
		/** The household's places (spec 7.8), own ones with a symbol and their name. */
		places?: PlaceFeature[];
		/** The selected listing's id, '' for none. */
		selectedId: string;
		/** The listing the pointer is on elsewhere on the page, '' for none. */
		hoverId: string;
		/** The map fits all pins again when this changes (another view or filter). */
		fitKey: string;
		/** Pixels at the bottom that a sheet covers, so a selected pin lands above it. */
		coverBottom: number;
		/** The same at the left, where the sheet is on a phone held sideways. */
		coverLeft?: number;
		/** How far the button at the bottom left reaches in over the map. */
		followLeft?: number;
		/** The size of the buttons in the map's top left corner. */
		tools?: { width: number; height: number };
		/** Says what the map shows, for people who can't see it. */
		label: string;
		onselect: (id: string) => void;
		onhover: (id: string) => void;
		/** The place that was tapped, whose whole name is shown; '' for none, 'id,id' for a shared spot. */
		placeId?: string;
		/** What to say after a place's name when it is tapped: the way from the chosen home. */
		placeNotes?: Record<string, string>;
		/** An own place at most this far from a home is part of the first view. */
		nearKm?: number;
		/** The own places in view, told when the map has moved. */
		onplaces?: (ids: string[]) => void;
		/**
		 * For a map inside a page that scrolls: it pans with two fingers or zooms
		 * with Ctrl/⌘ and the wheel, so the page still scrolls past it.
		 */
		cooperative?: boolean;
		/** What it says when the map can't load. */
		failedText?: string;
		/** Where the member stands ("Near me"), drawn as a dot; null when it is off. */
		me?: Fix | null;
		/**
		 * Spots to keep in view while the map follows the member; null when it does
		 * not. `keepZoom` when the member has zoomed, which following leaves alone.
		 */
		follow?: { spots: [lng: number, lat: number][]; keepZoom: boolean } | null;
		/** The member moved the map by hand. */
		onunfollow?: () => void;
		/** The member zoomed the map by hand. */
		onzoom?: () => void;
	};

	let {
		pins,
		areas,
		radiusKm,
		places = [],
		selectedId,
		hoverId,
		fitKey,
		coverBottom,
		coverLeft = 0,
		followLeft = 0,
		tools = { width: 0, height: 0 },
		label,
		onselect,
		onhover,
		placeId = $bindable(''),
		placeNotes = {},
		nearKm = NEAR_PLACE_KM,
		onplaces,
		cooperative = false,
		failedText = m.map_failed(),
		me = null,
		follow = null,
		onunfollow,
		onzoom
	}: Props = $props();

	/** OpenFreeMap's quiet style; its colours are replaced with the app's. */
	const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
	const PIN_LAYERS = ['pins', 'pins-cluster', 'focus'];
	const PLACE_LAYERS = ['place-name', 'own-places', 'own-names', 'place-spots', 'places'];
	/** How far from a place's mark a tap still counts, for a finger. */
	const TAP_SLACK = 6;
	const EDGE = 56;
	/** The column at the right with the credits and the zoom buttons, and a little air. */
	const BUTTONS = 76;
	/** Room over a chosen pin, whose tag stands above its spot. */
	const PIN_ROOM = 40;
	/** At least this much of the map is used when it fits homes and places above a sheet. */
	const MIN_VIEW = 120;
	/** The same for the member and the nearest home, which must not end up under the sheet. */
	const FOLLOW_MIN_VIEW = 40;
	/** A home's tag and a group's, as pin-image.ts draws them: their size, a tag's tail included, and how far over the spot they end. */
	const TAG = { width: 46, height: 32, above: 5 };
	const GROUP_TAG = { width: 56, height: 38, above: 5 };

	let container: HTMLDivElement;
	let map: MapLibreMap | null = null;
	let ready = $state(false);
	let failed = $state(false);
	/** The member has moved the map since it last went to the chosen home. */
	let touched = false;

	const pinImage: ExpressionSpecification = [
		'concat',
		'pin:',
		['get', 'band'],
		':',
		['to-string', ['get', 'score']],
		':',
		['case', ['get', 'isNew'], '1', '0'],
		':',
		['get', 'mark']
	];

	function pinFor(id: string) {
		return pins.features.find((feature) => feature.properties.id === id);
	}

	/** Glides to a point, which lands in the middle of what the sheet leaves free. */
	function move(options: { center: [number, number]; zoom?: number }, instant = false) {
		map?.easeTo({
			...options,
			offset: [coverLeft / 2, (tools.height + PIN_ROOM - coverBottom) / 2],
			duration: instant || prefersReducedMotion.current ? 0 : 300,
			// Arrives fast and settles, like everything else that moves here.
			easing: (t) => 1 - Math.pow(1 - t, 3)
		});
	}

	let ownPlaces = $derived(places.filter((place) => place.properties.own));

	/** The first view: the pins and the own places near them. */
	function firstView() {
		// A map of one home is small: it goes closer, to the streets around it.
		return fitBounds(
			pins,
			areas,
			placesNearPins(places, pins, nearKm),
			cooperative ? 0.012 : undefined
		);
	}

	/** Shows every pin and every own place; without pins the search areas. */
	export function fitAll() {
		fitTo(fitBounds(pins, areas, ownPlaces));
	}

	/** Shows places together with the chosen home, or without one the middle of the homes. */
	export function showPlaces(ids: string[]) {
		const spots = places
			.filter((place) => ids.includes(place.properties.id))
			.map((place) => place.geometry.coordinates);
		const chosen = pinFor(selectedId)?.geometry.coordinates;
		if (chosen) spots.push(chosen);
		if (spots.every(isClear)) return;
		if (!chosen) {
			const [[west, south], [east, north]] = fitBounds(pins, areas);
			spots.push([(west + east) / 2, (south + north) / 2]);
		}
		const bounds = boundsOf(spots, chosen ? 0.002 : undefined);
		if (bounds) fitTo(bounds, BUTTONS);
	}

	function fitTo(
		bounds: Bounds,
		right = sideRoom(),
		minView = MIN_VIEW,
		left = EDGE,
		maxZoom = 15
	) {
		if (!map) return;
		touched = true;
		const room = container.clientHeight - fitTop() - minView;
		map.fitBounds(bounds, {
			padding: {
				top: fitTop(),
				left: coverLeft ? coverLeft + EDGE / 2 : left,
				right,
				bottom: Math.max(0, Math.min(EDGE + coverBottom, room))
			},
			maxZoom,
			duration: prefersReducedMotion.current ? 0 : 400
		});
	}

	/** The view as it was before "Near me" moved it. */
	let remembered: { center: [number, number]; zoom: number } | null = null;

	export function rememberView() {
		if (!map) return;
		const { lng, lat } = map.getCenter();
		remembered = { center: [lng, lat], zoom: map.getZoom() };
	}

	export function restoreView() {
		if (!map || !remembered) return;
		touched = true;
		map.easeTo({ ...remembered, duration: prefersReducedMotion.current ? 0 : 400 });
		remembered = null;
	}

	/** Room at the right: on a small map the credits and the zoom buttons would cover a home there. */
	const sideRoom = () => (cooperative ? BUTTONS : EDGE);

	/** Room at the top for a tag, under the buttons there. */
	const fitTop = () => Math.max(EDGE, tools.height + PIN_ROOM);

	/** Whether a spot and the name under it are in view, clear of the buttons, the sheet and the edges. */
	function isClear(spot: [number, number]): boolean {
		if (!map) return false;
		const { x, y } = map.project(spot);
		return (
			x > coverLeft + TAP_SLACK * 4 &&
			x < container.clientWidth - BUTTONS &&
			y < container.clientHeight - coverBottom - EDGE &&
			y > (x < tools.width + TAP_SLACK ? tools.height : 0) + PIN_ROOM
		);
	}

	/** Whether a spot is on the map and not under the sheet. */
	function isFree(spot: [number, number]): boolean {
		if (!map) return false;
		const { x, y } = map.project(spot);
		return (
			x >= coverLeft &&
			y >= 0 &&
			x <= container.clientWidth &&
			y <= container.clientHeight - coverBottom
		);
	}

	/** The place whose mark is at the pointer, or close enough to it for a finger. */
	function placeAt(instance: MapLibreMap, { point }: MapMouseEvent): string | undefined {
		const [hit] = instance.queryRenderedFeatures(
			[
				[point.x - TAP_SLACK, point.y - TAP_SLACK],
				[point.x + TAP_SLACK, point.y + TAP_SLACK]
			],
			{ layers: PLACE_LAYERS }
		);
		return hit ? String(hit.properties.id) : undefined;
	}

	/** Parts places that share a disc by zooming in; false when they share the spot too. */
	function partPlaces(instance: MapLibreMap, ids: string[]): boolean {
		const spots = ownPlaces
			.filter((place) => ids.includes(place.properties.id))
			.map((place) => place.geometry.coordinates);
		const [[west, south], [east, north]] = [
			[Math.min(...spots.map(([lng]) => lng)), Math.min(...spots.map(([, lat]) => lat))],
			[Math.max(...spots.map(([lng]) => lng)), Math.max(...spots.map(([, lat]) => lat))]
		];
		const apart = instance.project([west, south]).dist(instance.project([east, north]));
		const zoom = instance.getZoom() + Math.log2(90 / apart);
		if (zoom > instance.getMaxZoom()) return false;
		touched = true;
		onunfollow?.();
		move({ center: [(west + east) / 2, (south + north) / 2], zoom });
		return true;
	}

	function tellPlaces() {
		if (!map || !onplaces) return;
		onplaces(
			ownPlaces
				.filter((place) => isFree(place.geometry.coordinates))
				.map((place) => place.properties.id)
		);
	}

	/** What the arranged layers show now, so that drawing them does not go round in circles. */
	const shown: Record<string, string> = {};
	function show(source: string, features: Feature[]) {
		const text = JSON.stringify(features);
		if (shown[source] === text) return;
		shown[source] = text;
		const target = map?.getSource<GeoJSONSource>(source);
		type Data = Parameters<GeoJSONSource['setData']>[0];
		target?.setData({ type: 'FeatureCollection', features } as Data);
	}

	/**
	 * Lays out what depends on where things are on the screen: the chosen and the
	 * hovered pin, and the own places around the homes' tags.
	 */
	function arrange() {
		if (!map || !ready) return;
		const instance = map;
		const tags: TagBox[] = [];
		const groups: { x: number; y: number }[] = [];
		const onScreen = instance.queryRenderedFeatures({ layers: ['pins', 'pins-cluster'] });
		for (const { geometry, layer } of onScreen) {
			const { coordinates } = geometry as { type: string; coordinates: [number, number] };
			const at = instance.project(coordinates);
			const group = layer.id === 'pins-cluster';
			if (group) groups.push(at);
			tags.push(tagBox(at, group ? GROUP_TAG : TAG));
		}

		show(
			'focus',
			[
				[hoverId, 'hover'],
				[selectedId, 'selected']
			].flatMap(([id, ring]) => {
				const pin = id ? pinFor(id) : undefined;
				if (!pin) return [];
				let at = instance.project(pin.geometry.coordinates);
				// On top of a group's tag it would hide the count: it stands on the tag instead.
				const under = groups.find((group) => overlap(tagBox(at, TAG), tagBox(group, GROUP_TAG)));
				let { geometry } = pin;
				if (under) {
					at = instance.project(pin.geometry.coordinates);
					at.y = under.y - GROUP_TAG.height;
					geometry = { type: 'Point', coordinates: instance.unproject(at).toArray() };
				}
				tags.push(tagBox(at, TAG));
				return [{ ...pin, geometry, properties: { ...pin.properties, ring } }];
			})
		);

		const tapped = placeId ? placeId.split(',') : [];
		const byId = new Map(places.map((place) => [place.properties.id, place]));
		const marks = arrangePlaces(
			ownPlaces.map(({ properties, geometry }) => {
				const { x, y } = instance.project(geometry.coordinates);
				return { id: properties.id, x, y };
			}),
			tags,
			tapped.length === 1 ? tapped[0] : ''
		).map((mark) => {
			const first = byId.get(mark.ids[0])!;
			const off = Math.hypot(mark.disc.x - mark.at.x, mark.disc.y - mark.at.y);
			const spot = first.geometry.coordinates;
			return {
				ids: mark.ids,
				place: first.properties,
				spot,
				at: off > 0 ? instance.unproject([mark.disc.x, mark.disc.y]).toArray() : spot,
				line: off > LINE_FROM
			};
		});
		show(
			'own-places',
			marks.map(({ ids, place, at }) => {
				const many = ids.length > 1;
				const named = many ? m.map_places_together({ count: ids.length }) : '';
				const open = ids.includes(tapped[0]);
				return {
					type: 'Feature',
					properties: {
						id: ids.join(','),
						image: many ? `places:${ids.length}` : `place:${place.category}`,
						// The tapped one has its name on a plate.
						label: open ? '' : named || place.label,
						short: open ? '' : named || place.short
					},
					geometry: { type: 'Point', coordinates: at }
				};
			})
		);
		show(
			'place-lines',
			marks
				.filter((mark) => mark.line)
				.flatMap(({ ids, spot, at }) => [
					{
						type: 'Feature',
						properties: { id: ids.join(',') },
						geometry: { type: 'LineString', coordinates: [spot, at] }
					},
					{
						type: 'Feature',
						properties: { id: ids.join(',') },
						geometry: { type: 'Point', coordinates: spot }
					}
				])
		);
		const open = tapped.flatMap((id) => byId.get(id) ?? []);
		show(
			'place-focus',
			open.slice(0, 1).map(({ properties, geometry }) => {
				const coordinates =
					marks.find((mark) => mark.ids.includes(properties.id))?.at ?? geometry.coordinates;
				const lines = open.map(({ properties: { id, name } }) =>
					[name, placeNotes[id]].filter(Boolean).join(' · ')
				);
				// The plate goes under the place, or over it when a home's tag is below.
				const { x, y } = instance.project(coordinates);
				const half = Math.min(110, Math.max(...lines.map((line) => line.length)) * 4 + 8);
				const taken = (top: number) =>
					tags.some((tag) =>
						overlap(tag, { left: x - half, right: x + half, top, bottom: top + 28 })
					);
				const upright = taken(y + 18) && !taken(y - 46) ? 'bottom' : 'top';
				// Near an edge, or the buttons at the right, the plate reaches inwards.
				const inwards =
					x + half > container.clientWidth - BUTTONS ? '-right' : x - half < 0 ? '-left' : '';
				return {
					type: 'Feature',
					properties: {
						id: placeId,
						name: lines.join('\n'),
						side: upright + inwards
					},
					geometry: { type: 'Point', coordinates }
				};
			})
		);
	}

	type Feature = {
		type: string;
		properties: Record<string, unknown>;
		geometry: { type: string; coordinates: unknown };
	};

	function tagBox({ x, y }: { x: number; y: number }, tag: typeof TAG): TagBox {
		const bottom = y - tag.above;
		return {
			left: x - tag.width / 2,
			right: x + tag.width / 2,
			top: bottom - tag.height,
			bottom
		};
	}

	const overlap = (a: TagBox, b: TagBox) =>
		a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

	onMount(() => {
		let removed = false;
		let tokens = readTokens();
		const ratio = Math.min(3, Math.ceil(window.devicePixelRatio || 1));
		// Not reactive: only the names of the images drawn so far.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const drawn = new Set<string>();
		const dark = matchMedia('(prefers-color-scheme: dark)');

		/** The colours of the layers this file adds, set when they are added and when the scheme changes. */
		function colourOwnLayers() {
			if (!map) return;
			const name = {
				'text-color': tokens.text,
				'text-halo-color': tokens.bg
			};
			const colours: Record<string, Record<string, string>> = {
				'area-rings': { 'line-color': tokens.accent },
				'area-centers': name,
				places: { 'circle-color': tokens.surface, 'circle-stroke-color': tokens.muted },
				'places-label': { ...name, 'text-color': tokens.muted },
				'own-names': name,
				'place-lines': { 'line-color': tokens.accent },
				'place-spots': { 'circle-color': tokens.accent, 'circle-stroke-color': tokens.bg },
				'place-name': { 'text-color': tokens.text },
				'me-area': { 'fill-color': tokens.action },
				'me-edge': { 'line-color': tokens.action },
				'me-halo': { 'circle-color': tokens.surface, 'circle-stroke-color': tokens.action },
				'me-dot': { 'circle-color': tokens.action },
				'me-heading': { 'text-color': tokens.action, 'text-halo-color': tokens.surface },
				'me-label': { 'text-color': tokens.action, 'text-halo-color': tokens.surface }
			};
			for (const [layer, properties] of Object.entries(colours)) {
				if (!map.getLayer(layer)) continue;
				for (const [property, value] of Object.entries(properties))
					map.setPaintProperty(layer, property, value);
			}
		}

		function recolour() {
			if (!map) return;
			tokens = readTokens();
			const layers = map.getStyle().layers as StyleLayer[];
			for (const change of restyle(layers, mapPalette(tokens))) {
				try {
					if (change.kind === 'paint')
						map.setPaintProperty(change.layer, change.property, change.value);
					else map.setLayoutProperty(change.layer, change.property, change.value);
				} catch {
					// A property this layer does not have: nothing to recolour.
				}
			}
			colourOwnLayers();
		}

		// Light or dark can change while the map is open; pins are drawn again in the new colours.
		function onSchemeChange() {
			requestAnimationFrame(() => {
				if (!map || removed) return;
				recolour();
				for (const name of drawn) if (map.hasImage(name)) map.removeImage(name);
				drawn.clear();
				map.triggerRepaint();
			});
		}

		void (async () => {
			// Starting a map takes long enough to stop the page halfway in.
			await atRest();
			if (removed) return;
			const [maplibregl] = await Promise.all([
				import('maplibre-gl'),
				// The score is typed in the stub's own face, so it has to be loaded first.
				document.fonts?.load('700 14px "Courier Prime"').catch(() => [])
			]);
			if (removed) return;

			const instance = new maplibregl.Map({
				container,
				style: STYLE_URL,
				bounds: firstView(),
				fitBoundsOptions: {
					padding: { top: fitTop(), left: EDGE, right: sideRoom(), bottom: EDGE },
					maxZoom: 15
				},
				attributionControl: false,
				minZoom: 3,
				maxZoom: 18,
				dragRotate: false,
				pitchWithRotate: false,
				cooperativeGestures: cooperative,
				locale: {
					'CooperativeGesturesHandler.WindowsHelpText': m.map_gesture_windows(),
					'CooperativeGesturesHandler.MacHelpText': m.map_gesture_mac(),
					'CooperativeGesturesHandler.MobileHelpText': m.map_gesture_mobile(),
					'NavigationControl.ZoomIn': m.map_zoom_in(),
					'NavigationControl.ZoomOut': m.map_zoom_out(),
					'AttributionControl.ToggleAttribution': m.map_attribution(),
					'AttributionControl.MapFeedback': m.map_feedback()
				}
			});
			map = instance;
			instance.touchZoomRotate.disableRotation();
			// Own places, and homes that came without a position, are placed by
			// openrouteservice's geocoder (spec 7.8), so the map credits it.
			instance.addControl(
				new maplibregl.AttributionControl({
					compact: true,
					customAttribution:
						'© <a href="https://openrouteservice.org" target="_blank" rel="noopener noreferrer">openrouteservice.org</a> (HeiGIT)'
				}),
				'top-right'
			);
			// MapLibre opens the compact attribution on load; start it folded,
			// so it does not cover the top of a phone's map (the ⓘ unfolds it).
			void instance.once('load', () => {
				container
					.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show')
					?.classList.remove('maplibregl-compact-show');
			});
			instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

			// The tag images are drawn when a layer first asks for them.
			instance.on('styleimagemissing', (event) => {
				const spec = parsePinImageName(event.id);
				if (!spec || instance.hasImage(event.id)) return;
				const { image, ...options } = drawPinImage(spec, tokens, ratio);
				instance.addImage(event.id, image, options);
				drawn.add(event.id);
			});

			instance.on('error', () => {
				// Before the style is in there is no map to show; later errors are single tiles.
				if (!ready) failed = true;
			});

			instance.on('style.load', () => {
				recolour();
				// The style's own label font, which its glyph server has.
				const textFont = ['Noto Sans Regular'];
				// Names follow the page's text size, up to where they would fill the map.
				const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
				const scale = Math.min(1.6, Math.max(1, rootSize / 16));
				/** A distance in pixels as the ems a layer's text offset is given in. */
				const ems = (pixels: number, size: number) => pixels / (size * scale);

				const empty = { type: 'FeatureCollection', features: [] } as const;
				instance.addSource('area-rings', { type: 'geojson', data: empty });
				instance.addSource('area-centers', { type: 'geojson', data: empty });
				instance.addSource('places', { type: 'geojson', data: empty });
				instance.addSource('pins', {
					type: 'geojson',
					data: empty,
					cluster: true,
					clusterRadius: 44,
					clusterMaxZoom: 15,
					// The best score in a cluster, shown on its tag.
					clusterProperties: { best: ['max', ['get', 'score']] }
				});
				instance.addSource('focus', { type: 'geojson', data: empty });
				instance.addSource('own-places', { type: 'geojson', data: empty });
				instance.addSource('place-lines', { type: 'geojson', data: empty });
				instance.addSource('place-focus', { type: 'geojson', data: empty });
				instance.addSource('me', { type: 'geojson', data: empty });
				instance.addSource('me-area', { type: 'geojson', data: empty });

				// How far off the member's position may be, under everything of ours.
				instance.addLayer({
					id: 'me-area',
					type: 'fill',
					source: 'me-area',
					paint: { 'fill-opacity': 0.1 }
				});
				instance.addLayer({
					id: 'me-edge',
					type: 'line',
					source: 'me-area',
					paint: { 'line-width': 1, 'line-opacity': 0.5 }
				});

				// The search radius: where "too far" begins.
				instance.addLayer({
					id: 'area-rings',
					type: 'line',
					source: 'area-rings',
					paint: {
						'line-width': 1.5,
						'line-opacity': 0.7,
						'line-dasharray': [3, 3]
					}
				});
				instance.addLayer({
					id: 'area-centers',
					type: 'symbol',
					source: 'area-centers',
					layout: {
						// Hidden under a home's tag or a place's disc, rather than sticking out behind it.
						'icon-image': 'area-key',
						'text-field': ['get', 'name'],
						'text-font': textFont,
						'text-size': 12 * scale,
						'text-anchor': 'top',
						'text-offset': [0, ems(12, 12)],
						'text-optional': true
					},
					paint: {
						'text-halo-width': 1.5
					}
				});
				// The default places (shops, health care, bus) are quiet rings under the pins.
				instance.addLayer({
					id: 'places',
					type: 'circle',
					source: 'places',
					paint: {
						'circle-radius': 4.5,
						'circle-stroke-width': 1.5
					}
				});
				instance.addLayer({
					id: 'places-label',
					type: 'symbol',
					source: 'places',
					minzoom: 13,
					layout: {
						'text-field': ['get', 'label'],
						'text-font': textFont,
						'text-size': 11 * scale,
						'text-anchor': 'top',
						'text-offset': [0, ems(8, 11)],
						'text-optional': true
					},
					paint: {
						'text-halo-width': 1.5
					}
				});
				// The household's own places lie under the homes' tags; arrange() moves a
				// disc that a tag would cover, with a line back to its spot.
				instance.addLayer({
					id: 'place-lines',
					type: 'line',
					source: 'place-lines',
					paint: { 'line-width': 1.5 }
				});
				instance.addLayer({
					id: 'place-spots',
					type: 'circle',
					source: 'place-lines',
					filter: ['==', ['geometry-type'], 'Point'],
					paint: { 'circle-radius': 3, 'circle-stroke-width': 1.5 }
				});
				// The names have a layer under all the discs, which take their room first.
				instance.addLayer({
					id: 'own-names',
					type: 'symbol',
					source: 'own-places',
					layout: {
						'text-field': ['step', ['zoom'], ['get', 'short'], 14, ['get', 'label']],
						'text-font': textFont,
						'text-size': 13 * scale,
						'text-max-width': 9,
						'text-padding': 0,
						// A name moves to whichever side has room for it, clear of the homes.
						'text-variable-anchor': [
							'top',
							'left',
							'right',
							'top-left',
							'top-right',
							'bottom',
							'bottom-left',
							'bottom-right'
						],
						'text-radial-offset': ems(17, 13),
						'text-justify': 'auto'
					},
					paint: {
						'text-halo-width': 2
					}
				});
				instance.addLayer({
					id: 'own-places',
					type: 'symbol',
					source: 'own-places',
					layout: {
						'icon-image': ['get', 'image'],
						'icon-padding': 0,
						'icon-allow-overlap': true
					}
				});
				const tagLayout = {
					'icon-allow-overlap': true,
					// The images have their own margin; more would push names away.
					'icon-padding': 0,
					// Pins keep the way the scores rank, the best on top.
					'symbol-sort-key': [
						'coalesce',
						['get', 'score'],
						['get', 'best'],
						0
					] as ExpressionSpecification
				};
				instance.addLayer({
					id: 'pins-cluster',
					type: 'symbol',
					source: 'pins',
					filter: ['has', 'point_count'],
					layout: {
						...tagLayout,
						// Above its point like a single pin.
						'icon-anchor': 'bottom',
						'icon-image': [
							'concat',
							'cluster:',
							['to-string', ['get', 'point_count']],
							':',
							['to-string', ['get', 'best']]
						] as ExpressionSpecification
					}
				});
				instance.addLayer({
					id: 'pins',
					type: 'symbol',
					source: 'pins',
					filter: ['!', ['has', 'point_count']],
					layout: {
						...tagLayout,
						'icon-image': pinImage,
						'icon-anchor': 'bottom'
					}
				});
				// The selected and the hovered pin, drawn again on top with their ring.
				instance.addLayer({
					id: 'focus',
					type: 'symbol',
					source: 'focus',
					layout: {
						'icon-allow-overlap': true,
						'icon-anchor': 'bottom',
						'icon-image': [
							'concat',
							pinImage,
							':',
							['get', 'ring']
						] as unknown as ExpressionSpecification
					}
				});
				// Where the member stands: a ringed dot in the action colour, which no
				// place or home has, named "You", with a wedge the way they walk.
				instance.addLayer({
					id: 'me-halo',
					type: 'circle',
					source: 'me',
					paint: { 'circle-radius': 11, 'circle-stroke-width': 2.5 }
				});
				instance.addLayer({
					id: 'me-dot',
					type: 'circle',
					source: 'me',
					paint: { 'circle-radius': 6.5 }
				});
				instance.addLayer({
					id: 'me-heading',
					type: 'symbol',
					source: 'me',
					filter: ['has', 'heading'],
					layout: {
						'text-field': '▲',
						'text-font': textFont,
						'text-size': 13 * scale,
						'text-offset': [0, -1.7],
						'text-rotate': ['get', 'heading'],
						'text-rotation-alignment': 'map',
						'text-allow-overlap': true,
						'text-ignore-placement': true
					},
					paint: { 'text-halo-width': 1.5 }
				});
				instance.addLayer({
					id: 'me-label',
					type: 'symbol',
					source: 'me',
					layout: {
						'text-field': m.map_you(),
						'text-font': textFont,
						'text-size': 13 * scale,
						'text-anchor': 'top',
						'text-offset': [0, 1],
						'text-allow-overlap': true,
						'text-ignore-placement': true
					},
					paint: { 'text-halo-width': 2 }
				});
				// The whole name of the place that was tapped, on top of everything.
				instance.addLayer({
					id: 'place-name',
					type: 'symbol',
					source: 'place-focus',
					layout: {
						'icon-image': 'place-plate',
						'icon-text-fit': 'both',
						'icon-text-fit-padding': [4, 8, 4, 8],
						'icon-allow-overlap': true,
						'icon-ignore-placement': true,
						'text-field': ['get', 'name'],
						'text-font': textFont,
						'text-size': 14 * scale,
						'text-max-width': 14,
						'text-anchor': ['get', 'side'],
						'text-offset': [
							'match',
							['get', 'side'],
							...(['top', 'bottom'] as const).flatMap((side) => {
								const down = (side === 'top' ? 1 : -1) * ems(22, 14);
								const across = ems(8, 14);
								return [
									[side, ['literal', [0, down]]],
									[`${side}-left`, ['literal', [-across, down]]],
									[`${side}-right`, ['literal', [across, down]]]
								].flat(1);
							}),
							['literal', [0, ems(22, 14)]]
						] as unknown as ExpressionSpecification,
						'text-allow-overlap': true,
						'text-ignore-placement': true
					}
				});
				colourOwnLayers();
				instance.on('moveend', () => {
					tellPlaces();
					arrange();
				});
				// Once everything is drawn the homes' tags are where they will stay.
				instance.on('idle', arrange);
				// A drag says "look elsewhere"; a zoom only how close. A pinch starts
				// both, and counts as a zoom.
				instance.on('dragstart', (event) => {
					const touches = (event.originalEvent as TouchEvent | undefined)?.touches;
					if (!event.originalEvent || (touches && touches.length > 1)) return;
					touched = true;
					onunfollow?.();
				});
				let zooming = false;
				instance.on('zoomstart', (event) => {
					if (!event.originalEvent) return;
					touched = true;
					zooming = true;
				});
				instance.on('zoomend', () => {
					if (!zooming) return;
					zooming = false;
					onzoom?.();
				});
				ready = true;
			});

			instance.on('click', (event: MapMouseEvent) => {
				const [hit] = instance.queryRenderedFeatures(event.point, { layers: PIN_LAYERS });
				// A home comes first. A place only says its name and leaves the chosen home as it is.
				const place = hit ? undefined : placeAt(instance, event);
				if (place?.includes(',') && partPlaces(instance, place.split(','))) return;
				placeId = place && place !== placeId ? place : '';
				if (place) return;
				if (!hit) return onselect('');
				if (hit.layer.id === 'pins-cluster') {
					// A cluster opens up: zoom to where its pins part.
					const geometry = hit.geometry as { type: string; coordinates: [number, number] };
					void instance
						.getSource<GeoJSONSource>('pins')!
						.getClusterExpansionZoom(Number(hit.properties.cluster_id))
						.then((zoom) => {
							touched = true;
							onunfollow?.();
							if (geometry.type === 'Point') move({ center: geometry.coordinates, zoom });
						});
					return;
				}
				onselect(String(hit.properties.id));
			});

			instance.on('mousemove', (event: MapMouseEvent) => {
				const [hit] = instance.queryRenderedFeatures(event.point, { layers: PIN_LAYERS });
				instance.getCanvas().style.cursor = hit || placeAt(instance, event) ? 'pointer' : '';
				onhover(hit && hit.layer.id !== 'pins-cluster' ? String(hit.properties.id) : '');
			});
			instance.getCanvasContainer().addEventListener('mouseleave', () => onhover(''));

			dark.addEventListener('change', onSchemeChange);
		})();

		return () => {
			removed = true;
			dark.removeEventListener('change', onSchemeChange);
			map?.remove();
			map = null;
		};
	});

	// The pins follow the sliders and filters. The chosen home is drawn on its own,
	// so it is not also counted in a group behind it.
	$effect(() => {
		if (!ready || !map) return;
		map.getSource<GeoJSONSource>('pins')?.setData({
			...pins,
			features: pins.features.filter((pin) => pin.properties.id !== selectedId)
		});
	});

	// The default places; the own ones are laid out by arrange().
	$effect(() => {
		if (!ready || !map) return;
		map.getSource<GeoJSONSource>('places')?.setData({
			type: 'FeatureCollection',
			features: places.filter((place) => !place.properties.own)
		});
	});

	$effect(() => {
		void [ready, places, coverBottom];
		untrack(tellPlaces);
	});

	$effect(() => {
		void [ready, pins, places, placeId, placeNotes, selectedId, hoverId];
		untrack(arrange);
	});

	// A tapped default place has its name on the plate instead.
	$effect(() => {
		if (!ready || !map) return;
		map.setFilter('places-label', ['!=', ['get', 'id'], placeId]);
	});

	// A mark and a ring at each search area's center.
	$effect(() => {
		if (!ready || !map) return;
		const { centers, rings } = areaFeatures(areas, radiusKm);
		map.getSource<GeoJSONSource>('area-centers')?.setData({
			type: 'FeatureCollection',
			features: centers
		});
		map.getSource<GeoJSONSource>('area-rings')?.setData({
			type: 'FeatureCollection',
			features: rings
		});
	});

	// Selecting a pin, here or from the list, eases the map to it.
	let movedTo = '';
	let movedCover = 0;
	let movedBefore = false;
	$effect(() => {
		const id = selectedId;
		const cover = coverBottom;
		// A map of one home opens on it and its places, and stays there.
		if (!ready || !map || cooperative) return;
		const pin = id ? untrack(() => pinFor(id)) : undefined;
		if (!pin) {
			movedTo = '';
			return;
		}
		// While the map follows the member it keeps both in view itself.
		if (untrack(() => follow)) {
			movedTo = id;
			movedCover = cover;
			touched = false;
			return;
		}
		if (movedTo === id) {
			// The sheet got its height, or the travel times: the home moves along above it.
			if (cover !== movedCover && !touched) move({ center: pin.geometry.coordinates });
			movedCover = cover;
			return;
		}
		movedTo = id;
		movedCover = cover;
		touched = false;
		// A selection that came with the page (the way back from a listing) is
		// there from the start; only later ones glide.
		const instant = !movedBefore;
		movedBefore = true;
		move(
			{
				center: pin.geometry.coordinates,
				zoom: Math.max(
					untrack(() => map?.getZoom() ?? 0),
					13
				)
			},
			instant
		);
	});

	// Another view or filter shows other pins: fit them.
	let fitted = untrack(() => fitKey);
	$effect(() => {
		const key = fitKey;
		if (key === fitted) return;
		fitted = key;
		if (ready) untrack(() => fitTo(firstView()));
	});

	// The dot and, around it, how far off it may be.
	$effect(() => {
		const fix = me;
		if (!ready || !map) return;
		const feature = (type: string, coordinates: unknown, properties = {}) => [
			{ type: 'Feature', properties, geometry: { type, coordinates } }
		];
		const heading = fix?.heading == null ? {} : { heading: fix.heading };
		show('me', fix ? feature('Point', [fix.lng, fix.lat], heading) : []);
		show('me-area', fix ? feature('Polygon', [circleRing(fix, fix.accuracy / 1000)]) : []);
	});

	// Following the member: one spot is centred on, several are all fitted in.
	$effect(() => {
		const following = follow;
		void [coverBottom, coverLeft];
		if (!ready || !map || !following) return;
		untrack(() => {
			const { spots, keepZoom } = following;
			if (spots.length === 1) {
				move({
					center: spots[0],
					...(keepZoom ? {} : { zoom: Math.max(map!.getZoom(), 15) })
				});
				return;
			}
			const bounds = boundsOf(spots, 0.002);
			if (!bounds || !map) return;
			// The member and the homes stay above the sheet, also when little of
			// the map is left for them, and beside the button there.
			const beside = Math.min(
				followLeft + TAG.width / 2 + 8,
				container.clientWidth - BUTTONS - FOLLOW_MIN_VIEW
			);
			fitTo(bounds, BUTTONS + TAG.width / 2, FOLLOW_MIN_VIEW, Math.max(EDGE, beside), 16);
		});
	});

	$effect(() => {
		if (ready) map?.getCanvas().setAttribute('aria-label', label);
	});
</script>

<div class="listing-map" class:ready style:--cover-bottom="{coverBottom}px" bind:this={container}>
	{#if failed}
		<p class="map-failed warning" role="status">{failedText}</p>
	{/if}
</div>

<style>
	.listing-map {
		position: relative;
		width: 100%;
		height: 100%;
		background: var(--color-bg);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		overflow: hidden;
	}

	/* The scheme's ground shows while the style loads; the map fades in over it. */
	.listing-map :global(.maplibregl-canvas-container) {
		opacity: 0;
		transition: opacity 200ms ease-out;
	}

	.listing-map.ready :global(.maplibregl-canvas-container) {
		opacity: 1;
	}

	.map-failed {
		position: absolute;
		inset: 1rem 1rem auto;
		margin: 0;
	}

	/* MapLibre's own controls, drawn as counter buttons and tab-cap attribution */
	.listing-map :global(.maplibregl-ctrl-group) {
		border-radius: var(--radius);
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		box-shadow: none;
	}

	.listing-map :global(.maplibregl-ctrl-group button) {
		width: 2.75rem;
		height: 2.75rem;
		border-radius: 0;
		min-height: 0;
		padding: 0;
		background-color: transparent;
	}

	.listing-map :global(.maplibregl-ctrl-group button + button) {
		border-top: 1px solid var(--color-keyline);
	}

	/* The control icons are drawn in black: turn them over a dark scheme's surface. */
	@media (prefers-color-scheme: dark) {
		.listing-map :global(.maplibregl-ctrl-group button .maplibregl-ctrl-icon),
		.listing-map :global(.maplibregl-ctrl-attrib-button) {
			filter: invert(1);
		}
	}

	.listing-map :global(.maplibregl-ctrl-attrib) {
		background: color-mix(in srgb, var(--color-surface) 88%, transparent);
		color: var(--color-muted);
		font-family: var(--font-body);
		border-radius: var(--radius);
	}

	.listing-map :global(.maplibregl-ctrl-attrib a) {
		color: var(--color-accent);
	}

	.listing-map :global(.maplibregl-ctrl-attrib-button) {
		width: 2.75rem;
		height: 2.75rem;
		min-height: 0;
		padding: 0;
		background-color: transparent;
		background-repeat: no-repeat;
		background-position: center;
		background-size: 1.5rem;
	}

	/* Folded, the credits are one 2.75rem square around their button. */
	.listing-map :global(.maplibregl-ctrl-attrib.maplibregl-compact) {
		min-height: 2.75rem;
		padding: 0 2.75rem 0 0;
	}

	.listing-map :global(.maplibregl-ctrl-attrib.maplibregl-compact-show) {
		padding: 0.4rem 2.75rem 0.4rem 0.6rem;
	}

	/* The app puts a chevron on every summary; the credits button has its own icon. */
	.listing-map :global(.maplibregl-ctrl-attrib-button::before) {
		content: none;
	}

	/* The controls stay above the sheet that covers the map's bottom edge. */
	.listing-map :global(.maplibregl-ctrl-bottom-right) {
		bottom: var(--cover-bottom, 0);
		transition: bottom 240ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	.listing-map :global(.maplibregl-canvas:focus-visible),
	.listing-map :global(.maplibregl-canvas-container:focus-visible) {
		outline: 3px solid var(--color-accent);
		outline-offset: -3px;
	}

	@media (prefers-reduced-motion: reduce) {
		.listing-map :global(.maplibregl-canvas-container),
		.listing-map :global(.maplibregl-ctrl-bottom-right) {
			transition: none;
		}
	}
</style>
