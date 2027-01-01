import { parseAddress } from '#lib/geocode.ts';
import { cellCenter, type Cell, type GeomElement } from '#lib/surroundings.ts';

/**
 * What can be seen from the windows of the home in 3D (spec 7.21): the houses, streets, water and
 * trees of OpenStreetMap around it. One lookup is shared by the homes in a cell of about 100 m,
 * as in 7.18, and each home sees it from its own position. Everything is on flat ground.
 */

/** Metres east and north. */
export type Spot = [east: number, north: number];

export type House = {
	/** Its outline, without the first corner again at the end. */
	ring: Spot[];
	/** In metres; null when the map does not say. */
	height: number | null;
	/** A shed or a garage, which is low. */
	small?: true;
};

/** What is around the middle of a cell. */
export type Outside = {
	houses: House[];
	trees: Spot[];
	/** Lines of trees along streets. */
	rows: Spot[][];
	woods: Spot[][];
	greens: Spot[][];
	roads: { line: Spot[]; wide: number }[];
	/** Each with its outline first, then the islands in it. */
	water: Spot[][][];
};

/** Every house, tree and path is looked up this far from the middle of a cell. */
export const NEAR_M = 300;
/** Further away only houses and water are, from the map's own tiles. */
export const FAR_M = 1000;
const M_PER_DEGREE = 111_195;
const STOREY_M = 3;
/** A house whose address is at its door or by its wall is still the home's own. */
const BESIDE_M = 12;

type Position = { lat: number; lng: number };

/** Metres from one position to another, as good as exact this close. */
export function metresFrom(origin: Position) {
	const perLng = M_PER_DEGREE * Math.cos((origin.lat * Math.PI) / 180);
	return ({ lat, lng }: Position): Spot => [
		Math.round((lng - origin.lng) * perLng * 10) / 10,
		Math.round((lat - origin.lat) * M_PER_DEGREE * 10) / 10
	];
}

export function outsideQuery(center: Position): string {
	const lat = NEAR_M / M_PER_DEGREE;
	const lng = lat / Math.cos((center.lat * Math.PI) / 180);
	const corners = [center.lat - lat, center.lng - lng, center.lat + lat, center.lng + lng];
	return [
		`[out:json][timeout:25][bbox:${corners.map((degrees) => degrees.toFixed(5)).join(',')}];`,
		'(',
		'way["building"];',
		'relation["building"]["type"="multipolygon"];',
		'node["natural"="tree"];',
		'way["natural"~"^(tree_row|wood|scrub)$"];',
		'way["landuse"~"^(forest|grass|meadow|orchard|cemetery)$"];',
		'way["leisure"~"^(park|garden|pitch|playground)$"];',
		'way["highway"];',
		');',
		'out geom;'
	].join('\n');
}

/** "12", "12.5 m" and "12,5" are heights; anything else is not known. */
function numberIn(text: string | undefined): number | null {
	const value = parseFloat((text ?? '').replace(',', '.'));
	return value > 0 && value < 400 ? value : null;
}
const SMALL = /^(shed|garages?|carport|hut|roof|kiosk|greenhouse)$/;
const WIDE: [RegExp, number][] = [
	[/^(footway|path|cycleway|steps|pedestrian|bridleway)$/, 2.5],
	[/^(service|track)$/, 4]
];

const isSame = (a: Spot, b: Spot) => a[0] === b[0] && a[1] === b[1];

/** A large house's outline can come in pieces, in any order and either way around. */
function joined(lines: Spot[][]): Spot[][] {
	const left = lines.filter((line) => line.length > 1);
	const whole: Spot[][] = [];
	while (left.length > 0) {
		let line = left.pop()!;
		for (let i = 0; i < left.length && !isSame(line[0], line.at(-1)!); i++) {
			const next = left[i];
			const end = line.at(-1)!;
			if (!isSame(next[0], end) && !isSame(next.at(-1)!, end)) continue;
			line = [...line, ...(isSame(next[0], end) ? next : next.toReversed()).slice(1)];
			left.splice(i, 1);
			i = -1;
		}
		whole.push(line);
	}
	return whole;
}

/** A closed line as a ring; null for one that encloses nothing. */
function ringOf(line: Spot[]): Spot[] | null {
	const ring = line.length > 1 && isSame(line[0], line.at(-1)!) ? line.slice(0, -1) : line;
	return ring.length >= 3 ? ring : null;
}

/** What to keep of Overpass' answer. Water comes from the tiles, as the sea is in no outline here. */
export function readMap(elements: readonly GeomElement[], center: Position): Outside {
	const metres = metresFrom(center);
	const lineOf = (geometry: GeomElement['geometry']) =>
		(geometry ?? []).flatMap((at) => (at ? [metres({ lat: at.lat, lng: at.lon })] : []));
	const ringsOf = ({ geometry, members = [] }: GeomElement) => {
		const outer = members.filter(({ role }) => role !== 'inner').map((part) => part.geometry);
		return joined([geometry, ...outer].map(lineOf))
			.map(ringOf)
			.filter((ring) => ring !== null);
	};
	const all: Outside = {
		houses: [],
		trees: [],
		rows: [],
		woods: [],
		greens: [],
		roads: [],
		water: []
	};
	for (const element of elements) {
		const { building, natural, landuse, leisure, highway, ...tags } = element.tags ?? {};
		if (building) {
			if (building === 'no' || tags.location === 'underground') continue;
			const storeys = numberIn(tags['building:levels']);
			const height = numberIn(tags.height) ?? (storeys && storeys * STOREY_M + 1);
			for (const ring of ringsOf(element))
				all.houses.push({ ring, height, ...(SMALL.test(building) && { small: true as const }) });
		} else if (natural === 'tree') {
			if (element.lat !== undefined && element.lon !== undefined)
				all.trees.push(metres({ lat: element.lat, lng: element.lon }));
		} else if (natural === 'tree_row') all.rows.push(lineOf(element.geometry));
		else if (natural || landuse === 'forest') all.woods.push(...ringsOf(element));
		else if (landuse || leisure) all.greens.push(...ringsOf(element));
		else if (highway && (!tags.tunnel || tags.tunnel === 'no') && tags.area !== 'yes') {
			const wide = WIDE.find(([kinds]) => kinds.test(highway))?.[1] ?? 7;
			all.roads.push({ line: lineOf(element.geometry), wide });
		}
	}
	return all;
}

export function isIn([x, y]: Spot, ring: readonly Spot[]) {
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [a, b] = [ring[i], ring[j]];
		if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
			inside = !inside;
	}
	return inside;
}
function metresToRing([x, y]: Spot, ring: readonly Spot[]) {
	let least = Infinity;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [a, b] = [ring[j], ring[i]];
		const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
		const along = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1);
		const t = Math.min(1, Math.max(0, along));
		least = Math.min(least, Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y));
	}
	return least;
}

/** Which house the home is in: the one it is inside, or stands right beside. */
function ownHouse(houses: readonly House[], at: Spot): number | null {
	const inside = houses.findIndex(({ ring, small }) => !small && isIn(at, ring));
	if (inside >= 0) return inside;
	const far = houses.map(({ ring, small }) => (small ? Infinity : metresToRing(at, ring)));
	const least = Math.min(...far);
	return least <= BESIDE_M ? far.indexOf(least) : null;
}

/** What one home sees, in metres from it, without the house it is in. */
export type HomeView = Omit<Outside, 'houses'> & {
	houses: { ring: Spot[]; height: number; isGuess: boolean }[];
};

const SHED_M = 2.5;
/** A house of one storey and a half, where too few neighbours are known to go by. */
const USUAL_M = 6;
const ENOUGH = 5;

/**
 * What is around a home; null when no house is where the map has the home, as its place is then
 * not known well enough to say what it looks out on.
 */
export function viewFrom(outside: Outside, cell: Cell, home: Position): HomeView | null {
	const at = metresFrom(cellCenter(cell))(home);
	const own = ownHouse(outside.houses, at);
	if (own === null) return null;
	const moved = (line: Spot[]) => line.map(([x, y]): Spot => [x - at[0], y - at[1]]);
	const known = outside.houses
		.flatMap(({ height, small }) => (height && !small ? [height] : []))
		.sort((a, b) => a - b);
	const usual = known.length >= ENOUGH ? known[known.length >> 1] : USUAL_M;
	return {
		houses: outside.houses.flatMap(({ ring, height, small }, i) =>
			i === own
				? []
				: [
						{
							ring: moved(ring),
							height: height ?? (small ? SHED_M : usual),
							isGuess: height === null
						}
					]
		),
		trees: moved(outside.trees),
		rows: outside.rows.map(moved),
		woods: outside.woods.map(moved),
		greens: outside.greens.map(moved),
		roads: outside.roads.map(({ line, wide }) => ({ line: moved(line), wide })),
		water: outside.water.map((rings) => rings.map(moved))
	};
}

/** Whether a home's place is known to the house: a street alone could be any house on it. */
export const isPlaceKnown = (home: { address: string | null; lat: number | null }) =>
	home.lat !== null && home.address !== null && parseAddress(home.address) !== null;

export const MAX_FLOOR = 40;
/** How many stairs up a member says that the home is; null when that is no answer. */
export function parseFloor(text: string): number | null {
	const floor = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
	return floor <= MAX_FLOOR ? floor : null;
}

/** With a letter before or after it a word is another: "4 trummor", "garagevåning". */
const SAYS_FLOOR =
	/(?<![\p{L}\d])(?:(?:våning(?:en|splan)?|vån\.?|plan)\s*\d{1,2}(?:\s*(?:av|\/)\s*\d{1,2})?|\d{1,2}\s*(?:tr\.?|trappor(?: upp)?|trappa upp)|(?:en|två|tre|fyra|fem|sex|sju|åtta) trapp(?:a|or) upp|(?:första|andra|tredje|fjärde|femte|sjätte|sjunde|åttonde|nionde|tionde|översta) våning(?:en|splanet)?|(?:på )?bottenvåning(?:en)?|(?:on the )?(?:ground|top|\d{1,2}(?:st|nd|rd|th)) floor)(?![\p{L}\d])/iu;

/**
 * What an ad says about the floor, in its own words. Only shown beside the question, never
 * counted from: "våning 2" is one flight of stairs up to some landlords and two to others.
 */
export const floorInText = (text: string): string | null =>
	SAYS_FLOOR.exec(text)?.[0].trim() ?? null;
