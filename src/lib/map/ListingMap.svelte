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
	import { m } from '#lib/paraglide/messages.js';
	import {
		areaFeatures,
		fitBounds,
		placesNearPins,
		type Bounds,
		type PinCollection,
		type PlaceFeature
	} from './pins.ts';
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
		/** Says what the map shows, for people who can't see it. */
		label: string;
		onselect: (id: string) => void;
		onhover: (id: string) => void;
		/** The own places in view, told when the map has moved. */
		onplaces?: (ids: string[]) => void;
		/**
		 * For a map inside a page that scrolls: it pans with two fingers or zooms
		 * with Ctrl/⌘ and the wheel, so the page still scrolls past it.
		 */
		cooperative?: boolean;
		/** What it says when the map can't load. */
		failedText?: string;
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
		label,
		onselect,
		onhover,
		onplaces,
		cooperative = false,
		failedText = m.map_failed()
	}: Props = $props();

	/** OpenFreeMap's quiet style; its colours are replaced with the app's. */
	const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
	const PIN_LAYERS = ['pins', 'pins-cluster', 'focus'];
	const PLACE_LAYERS = ['place-focus', 'place-name', 'own-places', 'places'];
	/** An own place's disc, as drawn by pin-image.ts. */
	const DISC_RADIUS = 14;
	/** How far from a place's mark a tap still counts, for a finger. */
	const TAP_SLACK = 6;
	const EDGE = 56;

	let container: HTMLDivElement;
	let map: MapLibreMap | null = null;
	let ready = $state(false);
	let failed = $state(false);
	/** The place that was tapped, whose whole name is shown; '' for none. */
	let placeId = $state('');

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

	function move(options: { center?: [number, number]; zoom?: number }, instant = false) {
		if (!map) return;
		const padding = { top: 0, left: 0, right: 0, bottom: coverBottom };
		if (instant || prefersReducedMotion.current) map.jumpTo({ ...options, padding });
		else
			map.easeTo({
				...options,
				padding,
				duration: 300,
				// Arrives fast and settles, like everything else that moves here.
				easing: (t) => 1 - Math.pow(1 - t, 3)
			});
	}

	/**
	 * The first view: the pins and the own places near them. A map of one home
	 * stays on that home, and shows the places that happen to be close by.
	 */
	function firstView() {
		return fitBounds(pins, areas, cooperative ? [] : placesNearPins(places, pins));
	}

	/** Shows every pin and every own place; without pins the search areas. */
	export function fitAll() {
		fitTo(
			fitBounds(
				pins,
				areas,
				places.filter((place) => place.properties.own)
			)
		);
	}

	function fitTo(bounds: Bounds) {
		if (!map) return;
		map.fitBounds(bounds, {
			padding: { top: EDGE, left: EDGE, right: EDGE, bottom: EDGE + coverBottom },
			maxZoom: 15,
			duration: prefersReducedMotion.current ? 0 : 400
		});
	}

	/** The own place whose disc is under the pointer. Discs lie over the homes' tags, so they answer first. */
	function discAt(instance: MapLibreMap, { point }: MapMouseEvent): string | undefined {
		return places.findLast(
			({ properties, geometry }) =>
				properties.own && instance.project(geometry.coordinates).dist(point) <= DISC_RADIUS
		)?.properties.id;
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

	function tellPlaces() {
		if (!map || !onplaces) return;
		const view = map.getBounds();
		onplaces(
			places
				.filter((place) => place.properties.own && view.contains(place.geometry.coordinates))
				.map((place) => place.properties.id)
		);
	}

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
				'own-places': name,
				'place-name': { 'text-color': tokens.text }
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
					padding: { top: EDGE, left: EDGE, right: EDGE, bottom: EDGE },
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
			instance.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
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
				instance.addSource('place-focus', { type: 'geojson', data: empty });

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
						'icon-image': 'area-key',
						'icon-allow-overlap': true,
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
					filter: ['!', ['get', 'own']],
					paint: {
						'circle-radius': 4.5,
						'circle-stroke-width': 1.5
					}
				});
				instance.addLayer({
					id: 'places-label',
					type: 'symbol',
					source: 'places',
					filter: ['!', ['get', 'own']],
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
				const tagLayout = {
					'icon-allow-overlap': true,
					'icon-ignore-placement': true,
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
						// Above its point like a single pin, so an own place there leaves the count readable.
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
				// The household's own places lie over the pins, named at every zoom:
				// a cluster would otherwise cover the workplace in the middle of town.
				instance.addLayer({
					id: 'own-places',
					type: 'symbol',
					source: 'places',
					filter: ['get', 'own'],
					layout: {
						'icon-image': ['concat', 'place:', ['get', 'category']],
						'icon-allow-overlap': true,
						'icon-ignore-placement': true,
						'text-field': ['get', 'label'],
						'text-font': textFont,
						'text-size': 13 * scale,
						'text-max-width': 9,
						// The name moves to whichever side has room for it.
						'text-variable-anchor': ['top', 'left', 'right', 'bottom'],
						'text-radial-offset': ems(17, 13),
						'text-justify': 'auto',
						'text-optional': true
					},
					paint: {
						'text-halo-width': 2
					}
				});
				// The selected and the hovered pin, drawn again on top with their ring.
				instance.addLayer({
					id: 'focus',
					type: 'symbol',
					source: 'focus',
					layout: {
						'icon-allow-overlap': true,
						'icon-ignore-placement': true,
						'icon-anchor': 'bottom',
						'icon-image': [
							'concat',
							pinImage,
							':',
							['get', 'ring']
						] as unknown as ExpressionSpecification
					}
				});
				// The place that was tapped, on top of everything with its whole name.
				instance.addLayer({
					id: 'place-focus',
					type: 'symbol',
					source: 'place-focus',
					layout: {
						'icon-image': ['case', ['get', 'own'], ['concat', 'place:', ['get', 'category']], ''],
						'icon-allow-overlap': true,
						'icon-ignore-placement': true
					}
				});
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
						'text-max-width': 12,
						'text-anchor': 'top',
						'text-offset': [0, ems(22, 14)],
						'text-allow-overlap': true,
						'text-ignore-placement': true
					}
				});
				colourOwnLayers();
				instance.on('moveend', tellPlaces);
				ready = true;
			});

			instance.on('click', (event: MapMouseEvent) => {
				const disc = discAt(instance, event);
				const [hit] = disc
					? []
					: instance.queryRenderedFeatures(event.point, { layers: PIN_LAYERS });
				// Beside a disc a home comes first. A place only says its name and leaves the chosen home as it is.
				const place = disc ?? (hit ? undefined : placeAt(instance, event));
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
							if (geometry.type === 'Point') move({ center: geometry.coordinates, zoom });
						});
					return;
				}
				onselect(String(hit.properties.id));
			});

			instance.on('mousemove', (event: MapMouseEvent) => {
				const [hit] = discAt(instance, event)
					? []
					: instance.queryRenderedFeatures(event.point, { layers: PIN_LAYERS });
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

	// The pins follow the sliders and filters.
	$effect(() => {
		if (!ready || !map) return;
		map.getSource<GeoJSONSource>('pins')?.setData(pins);
	});

	$effect(() => {
		if (!ready || !map) return;
		map.getSource<GeoJSONSource>('places')?.setData({
			type: 'FeatureCollection',
			features: places
		});
		untrack(tellPlaces);
	});

	// A tapped place shows its whole name, in place of its usual mark.
	$effect(() => {
		if (!ready || !map) return;
		const id = placeId;
		map.getSource<GeoJSONSource>('place-focus')?.setData({
			type: 'FeatureCollection',
			features: places.filter((place) => place.properties.id === id)
		});
		const other: ExpressionSpecification = ['!=', ['get', 'id'], id];
		map.setFilter('own-places', ['all', ['get', 'own'], other]);
		map.setFilter('places-label', ['all', ['!', ['get', 'own']], other]);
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

	// The selected pin and the hovered one wear a ring.
	$effect(() => {
		if (!ready || !map) return;
		const features = [
			[hoverId, 'hover'],
			[selectedId, 'selected']
		].flatMap(([id, ring]) => {
			const pin = id ? pinFor(id) : undefined;
			return pin ? [{ ...pin, properties: { ...pin.properties, ring } }] : [];
		});
		map.getSource<GeoJSONSource>('focus')?.setData({
			type: 'FeatureCollection',
			features
		});
	});

	// Selecting a pin, here or from the list, eases the map to it.
	let movedTo = '';
	let movedBefore = false;
	$effect(() => {
		const id = selectedId;
		if (!ready || !map) return;
		const pin = id ? untrack(() => pinFor(id)) : undefined;
		if (!pin) {
			movedTo = '';
			return;
		}
		if (movedTo === id) return;
		movedTo = id;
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
