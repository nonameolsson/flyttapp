// The base map takes the app's colours (DESIGN.md), so water, land, roads and
// labels follow the colour scheme and light or dark. OpenFreeMap's `positron`
// style is the starting point; its layers are recoloured by what they draw,
// not by their ids, so a renamed layer still ends up in the right colour.

/** The scheme tokens (src/app.css) the map uses, as the colours they hold now. */
export type MapTokens = {
	bg: string;
	surface: string;
	text: string;
	muted: string;
	border: string;
	shell: string;
	shellText: string;
	light: string;
	lightInk: string;
	carbon: string;
	accent: string;
	action: string;
	keyline: string;
};

const TOKEN_VARS: Record<keyof MapTokens, string> = {
	bg: '--color-bg',
	surface: '--color-surface',
	text: '--color-text',
	muted: '--color-muted',
	border: '--color-border',
	shell: '--color-shell',
	shellText: '--color-shell-text',
	light: '--color-light',
	lightInk: '--color-light-ink',
	carbon: '--color-carbon',
	accent: '--color-accent',
	action: '--color-action',
	keyline: '--color-keyline'
};

/** Reads the current scheme from the page, light or dark as the device has it. */
export function readTokens(element: Element = document.documentElement): MapTokens {
	const style = getComputedStyle(element);
	return Object.fromEntries(
		Object.entries(TOKEN_VARS).map(([key, name]) => [key, style.getPropertyValue(name).trim()])
	) as MapTokens;
}

function parseHex(color: string): [number, number, number] | null {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1];
	if (!hex) return null;
	const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
	return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/**
 * `amount` of `b` mixed into `a`, as a hex colour (the map can't read CSS
 * `color-mix()`). A colour that isn't a hex value comes back as `a`.
 */
export function mix(a: string, b: string, amount: number): string {
	const from = parseHex(a);
	const to = parseHex(b);
	if (!from || !to) return a;
	return (
		'#' +
		from
			.map((channel, i) => Math.round(channel + (to[i] - channel) * amount))
			.map((channel) => channel.toString(16).padStart(2, '0'))
			.join('')
	);
}

export type MapPalette = {
	land: string;
	landuse: string;
	park: string;
	water: string;
	building: string;
	roadMinor: string;
	roadMajor: string;
	casing: string;
	rail: string;
	boundary: string;
	label: string;
	halo: string;
};

/** Quiet colours: the ground, a little darker or lighter for what is on it, and the pins carry the colour. */
export function mapPalette(tokens: MapTokens): MapPalette {
	return {
		land: tokens.bg,
		landuse: mix(tokens.bg, tokens.surface, 0.45),
		park: mix(tokens.bg, tokens.accent, 0.07),
		water: mix(tokens.bg, tokens.accent, 0.12),
		building: mix(tokens.bg, tokens.text, 0.07),
		roadMinor: mix(tokens.bg, tokens.muted, 0.3),
		roadMajor: mix(tokens.bg, tokens.muted, 0.5),
		casing: mix(tokens.bg, tokens.border, 0.6),
		rail: tokens.border,
		boundary: tokens.border,
		label: tokens.muted,
		halo: tokens.bg
	};
}

/** The part of a style layer the recolouring looks at. */
export type StyleLayer = { id: string; type: string; 'source-layer'?: string };

export type StyleChange =
	| { layer: string; kind: 'paint'; property: string; value: string }
	| { layer: string; kind: 'layout'; property: string; value: string };

const paint = (layer: string, property: string, value: string): StyleChange => ({
	layer,
	kind: 'paint',
	property,
	value
});
const hide = (layer: string): StyleChange => ({
	layer,
	kind: 'layout',
	property: 'visibility',
	value: 'none'
});

/** Layers that only add noise to a map of homes: points of interest, house numbers, airports. */
function isClutter(id: string, sourceLayer: string): boolean {
	return (
		sourceLayer === 'poi' ||
		sourceLayer === 'housenumber' ||
		sourceLayer === 'aerodrome_label' ||
		sourceLayer === 'mountain_peak' ||
		/^(poi|housenumber|airport|aerodrome)|shield/.test(id)
	);
}

/** What to change in the base style's layers so the map wears the palette. */
export function restyle(layers: readonly StyleLayer[], palette: MapPalette): StyleChange[] {
	const changes: StyleChange[] = [];
	for (const { id, type, 'source-layer': source = '' } of layers) {
		if (type === 'background') {
			changes.push(paint(id, 'background-color', palette.land));
		} else if (type === 'fill') {
			if (source === 'water') changes.push(paint(id, 'fill-color', palette.water));
			else if (source === 'park' || source === 'landcover')
				changes.push(paint(id, 'fill-color', palette.park));
			else if (source === 'landuse' || source === 'aeroway')
				changes.push(paint(id, 'fill-color', palette.landuse));
			else if (source === 'building') {
				changes.push(paint(id, 'fill-color', palette.building));
				changes.push(paint(id, 'fill-outline-color', palette.casing));
			}
		} else if (type === 'line') {
			if (source === 'waterway') changes.push(paint(id, 'line-color', palette.water));
			else if (source === 'boundary') changes.push(paint(id, 'line-color', palette.boundary));
			else if (source === 'transportation') {
				if (/rail|transit/.test(id)) changes.push(paint(id, 'line-color', palette.rail));
				else if (/casing|tunnel/.test(id)) changes.push(paint(id, 'line-color', palette.casing));
				else if (/motorway|trunk|primary|major/.test(id))
					changes.push(paint(id, 'line-color', palette.roadMajor));
				else changes.push(paint(id, 'line-color', palette.roadMinor));
			} else if (source === 'aeroway' || source === 'building') {
				changes.push(paint(id, 'line-color', palette.casing));
			}
		} else if (type === 'symbol') {
			if (isClutter(id, source)) {
				changes.push(hide(id));
			} else {
				changes.push(paint(id, 'text-color', palette.label));
				changes.push(paint(id, 'text-halo-color', palette.halo));
			}
		}
	}
	return changes;
}
