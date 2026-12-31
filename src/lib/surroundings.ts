import type { OverpassElement } from '#lib/places.ts';

/**
 * What is around a home (spec 7.18): the nearest preschool, school, shop and
 * so on, and what may be noisy close by, from OpenStreetMap. One lookup is
 * shared by the homes in a cell of about 100 m; distances are measured from
 * each home's own position, as the crow flies. OpenStreetMap can miss things,
 * so nothing found never means that there is nothing.
 */

export const CLOSE_BY_KINDS = [
	'preschool',
	'school',
	'grocery',
	'pharmacy',
	'park',
	'beach',
	'bus'
] as const;
export const NOISE_KINDS = ['road', 'railway', 'bar'] as const;

export type CloseByKind = (typeof CLOSE_BY_KINDS)[number];
export type NoiseKind = (typeof NOISE_KINDS)[number];
export type SurroundingKind = CloseByKind | NoiseKind;

/** [lat, lng] */
type Point = [number, number];

/** One object on the map: a point is a line of one point, an area its outline. */
export type MapFeature = {
	kind: SurroundingKind;
	name: string | null;
	/** A road's number ("9", "E 22"), shown when it has no name. */
	ref?: string;
	lines: Point[][];
};

/** About as far as one walks to a shop or a school. */
export const CLOSE_BY_RADIUS_M = 2000;
export const NOISE_RADIUS_M = 200;
/** A bar is heard less far than a road. */
export const BAR_RADIUS_M = 100;

/** Cells are a thousandth of a degree, so a home is at most this far from its cell's middle. */
const CELL_MARGIN_M = 65;
const M_PER_DEGREE = 111_195;
/** Of the objects that could be the nearest one, at most this many are kept. */
const KEEP_PER_KIND = 12;

export type Cell = { cell_lat: number; cell_lng: number };

export function cellCenter(cell: Cell): { lat: number; lng: number } {
	return { lat: cell.cell_lat / 1000, lng: cell.cell_lng / 1000 };
}

/**
 * The Overpass QL query for everything around a cell, with shapes. It asks for
 * a box, which the servers answer about three times faster than a circle;
 * `areaProfile()` leaves out what is too far off in its corners.
 */
export function surroundingsQuery(center: { lat: number; lng: number }): string {
	const around = (radius: number) => {
		const lat = (radius + CELL_MARGIN_M) / M_PER_DEGREE;
		const lng = lat / Math.cos((center.lat * Math.PI) / 180);
		const corners = [center.lat - lat, center.lng - lng, center.lat + lat, center.lng + lng];
		return `(${corners.map((degrees) => degrees.toFixed(5)).join(',')})`;
	};
	const near = around(CLOSE_BY_RADIUS_M);
	const noise = around(NOISE_RADIUS_M);
	return [
		'[out:json][timeout:25];',
		'(',
		`nwr["amenity"~"^(kindergarten|school|pharmacy)$"]${near};`,
		`nwr["shop"="supermarket"]${near};`,
		`nwr["leisure"="park"]${near};`,
		`nwr["natural"="beach"]${near};`,
		`node["highway"="bus_stop"]${near};`,
		`way["highway"~"^(motorway|trunk|primary|secondary)(_link)?$"]${noise};`,
		`way["railway"~"^(rail|light_rail|narrow_gauge|subway|tram)$"]${noise};`,
		`nwr["amenity"~"^(bar|pub|nightclub)$"]${around(BAR_RADIUS_M)};`,
		');',
		'out geom;'
	].join('\n');
}

type LatLon = { lat: number; lon: number };

/** An element of an Overpass answer with shapes (`out geom`). */
export type GeomElement = OverpassElement & {
	geometry?: (LatLon | null)[];
	members?: { type: string; role?: string; geometry?: (LatLon | null)[] }[];
};

function kindOf(tags: Record<string, string>): SurroundingKind | null {
	if (tags.amenity === 'kindergarten') return 'preschool';
	if (tags.amenity === 'school') return 'school';
	if (tags.amenity === 'pharmacy') return 'pharmacy';
	if (tags.shop === 'supermarket') return 'grocery';
	if (tags.amenity && /^(bar|pub|nightclub)$/.test(tags.amenity)) return 'bar';
	if (tags.leisure === 'park') return tags.access === 'private' ? null : 'park';
	if (tags.natural === 'beach') return tags.access === 'private' ? null : 'beach';
	if (tags.highway === 'bus_stop') return 'bus';
	// What runs in a tunnel is not heard.
	if (tags.tunnel && !['no', 'building_passage'].includes(tags.tunnel)) return null;
	if (tags.highway) return 'road';
	if (tags.railway) return 'railway';
	return null;
}

const round5 = (value: number) => Math.round(value * 1e5) / 1e5;

/** A shape's points; a gap in the answer splits the line. */
function toLines(geometry: readonly (LatLon | null)[]): Point[][] {
	const lines: Point[][] = [];
	let line: Point[] = [];
	for (const point of [...geometry, null]) {
		if (point) line.push([round5(point.lat), round5(point.lon)]);
		else if (line.length > 0) {
			lines.push(line);
			line = [];
		}
	}
	return lines;
}

function shapeOf(element: GeomElement): Point[][] {
	if (element.lat !== undefined && element.lon !== undefined)
		return toLines([{ lat: element.lat, lon: element.lon }]);
	if (element.geometry) return toLines(element.geometry);
	return (element.members ?? [])
		.filter((member) => member.geometry && member.role !== 'inner')
		.flatMap((member) => toLines(member.geometry!));
}

/** Metres from a position to a stretch between two points (a flat map is exact enough this close). */
function metresToSegment(from: { lat: number; lng: number }, a: Point, b: Point): number {
	const perLng = M_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180);
	const ax = (a[1] - from.lng) * perLng;
	const ay = (a[0] - from.lat) * M_PER_DEGREE;
	const dx = (b[1] - a[1]) * perLng;
	const dy = (b[0] - a[0]) * M_PER_DEGREE;
	const length2 = dx * dx + dy * dy;
	const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length2));
	return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Metres from a position to the nearest part of a shape. */
export function metresTo(from: { lat: number; lng: number }, lines: readonly Point[][]): number {
	let nearest = Infinity;
	for (const line of lines) {
		if (line.length === 1) nearest = Math.min(nearest, metresToSegment(from, line[0], line[0]));
		for (let i = 1; i < line.length; i++)
			nearest = Math.min(nearest, metresToSegment(from, line[i - 1], line[i]));
	}
	return nearest;
}

/** Only the stretches of a shape within `reach` metres. */
function clip(center: { lat: number; lng: number }, lines: Point[][], reach: number): Point[][] {
	const kept: Point[][] = [];
	for (const line of lines) {
		if (line.length === 1) {
			if (metresToSegment(center, line[0], line[0]) <= reach) kept.push(line);
			continue;
		}
		let run: Point[] = [];
		for (let i = 1; i < line.length; i++) {
			if (metresToSegment(center, line[i - 1], line[i]) <= reach) {
				if (run.length === 0) run.push(line[i - 1]);
				run.push(line[i]);
			} else if (run.length > 0) {
				kept.push(run);
				run = [];
			}
		}
		if (run.length > 0) kept.push(run);
	}
	return kept;
}

/**
 * What to save of an Overpass answer: per kind, the objects that can be the
 * nearest one from somewhere in the cell, and only the parts of their shapes
 * that can be the nearest part.
 */
export function chooseFeatures(
	elements: readonly GeomElement[],
	center: { lat: number; lng: number }
): MapFeature[] {
	const byKind = new Map<SurroundingKind, { feature: MapFeature; metres: number }[]>();
	for (const element of elements) {
		const tags = element.tags ?? {};
		const kind = kindOf(tags);
		if (!kind) continue;
		const lines = shapeOf(element);
		const metres = metresTo(center, lines);
		if (!Number.isFinite(metres)) continue;
		const name = (tags.name ?? tags.brand ?? '').trim().slice(0, 100) || null;
		// Several numbers on one stretch come as "9;11": the first is the main one.
		const ref = kind === 'road' ? tags.ref?.split(';')[0].trim().slice(0, 20) : undefined;
		const feature: MapFeature = { kind, name, ...(ref && { ref }), lines };
		byKind.set(kind, [...(byKind.get(kind) ?? []), { feature, metres }]);
	}
	return [...CLOSE_BY_KINDS, ...NOISE_KINDS].flatMap((kind) => {
		const found = (byKind.get(kind) ?? []).sort((a, b) => a.metres - b.metres);
		return found
			.filter(({ metres }) => metres <= found[0].metres + 2 * CELL_MARGIN_M)
			.slice(0, KEEP_PER_KIND)
			.map(({ feature, metres }) => ({
				...feature,
				lines: clip(center, feature.lines, metres + 2 * CELL_MARGIN_M)
			}));
	});
}

export type Nearest<K extends SurroundingKind = SurroundingKind> = {
	kind: K;
	name: string | null;
	ref?: string;
	metres: number;
};

export type AreaProfile = {
	/** One line per kind; a park or a beach, whichever is nearer, is one line. */
	closeBy: { kinds: CloseByKind[]; nearest: Nearest<CloseByKind> | null }[];
	/** Only what is near enough to be heard. */
	noise: Nearest<NoiseKind>[];
};

/** The lines the page shows, everyday needs first, also while the map data is on its way. */
export const CLOSE_BY_LINES: CloseByKind[][] = [
	['grocery'],
	['bus'],
	['pharmacy'],
	['park', 'beach'],
	['preschool'],
	['school']
];

/** What is close to one home, measured from its own position. */
export function areaProfile(
	features: readonly MapFeature[],
	home: { lat: number; lng: number }
): AreaProfile {
	const nearest = <K extends SurroundingKind>(kinds: readonly K[], within: number) => {
		let best: Nearest<K> | null = null;
		for (const feature of features) {
			const kind = kinds.find((k) => k === feature.kind);
			if (!kind) continue;
			const metres = metresTo(home, feature.lines);
			if (metres <= within && metres < (best?.metres ?? Infinity))
				best = { kind, name: feature.name, ...(feature.ref && { ref: feature.ref }), metres };
		}
		return best;
	};
	return {
		closeBy: CLOSE_BY_LINES.map((kinds) => ({ kinds, nearest: nearest(kinds, CLOSE_BY_RADIUS_M) })),
		noise: NOISE_KINDS.flatMap(
			(kind) => nearest([kind], kind === 'bar' ? BAR_RADIUS_M : NOISE_RADIUS_M) ?? []
		)
	};
}

/** What the part opens with: what could decide it, then the shop and the bus. */
export function highlights(area: AreaProfile): Nearest[] {
	return [
		...area.noise.filter(({ kind }) => kind !== 'bar'),
		...area.closeBy.flatMap(({ nearest }) =>
			nearest && (nearest.kind === 'grocery' || nearest.kind === 'bus') ? [nearest] : []
		)
	];
}

/** A road this close is likely heard indoors; a railway is said as far as it is looked for. */
const LOUD_ROAD_M = 50;

/** The road or railway worth a warning beside the home, nearest first. */
export function loud(area: AreaProfile): Nearest[] {
	return area.noise.filter(
		({ kind, metres }) => kind === 'railway' || (kind === 'road' && metres <= LOUD_ROAD_M)
	);
}

/** Metres as they are read: to the nearest ten, and kilometres with a decimal from 1,000. */
export function roundDistance(metres: number): { unit: 'm' | 'km'; value: number } {
	const tens = Math.max(10, Math.round(metres / 10) * 10);
	return tens < 1000
		? { unit: 'm', value: tens }
		: { unit: 'km', value: Math.round(metres / 100) / 10 };
}
