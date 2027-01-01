import { cornerParts, isCornerSofa } from '#lib/corner-sofa.ts';
import {
	reach,
	roomAt,
	roomCm,
	type Furniture,
	type Place,
	type PlanScale,
	type Room
} from '#lib/furniture.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { correctPlan, sizeText, type CorrectedPlan, type Measure } from '#lib/plan-measure.ts';
import { isBalcony, isOutside, isRug, isWetRoom } from '#lib/plan-model.ts';

/**
 * Two homes' floor plans side by side (issue #345, spec 7.3, 7.21): which drawings are shown,
 * which part of each, and the table under them. Only arithmetic, and nothing is judged: no text
 * says that one home is better or that something fits.
 */

/** One of a home's floor plans with what is known about it, the household's own before AI's. */
export type PlanToCompare = {
	url: string;
	/** Which of the home's drawings it is, as its furniture page counts them: 1 and up. */
	drawing: number;
	picture: string;
	scale: PlanScale | null;
	/** Only AI has read the scale: no member has saved one or measured. */
	guessed: boolean;
	/** The rooms as they are drawn, before what is measured corrects them. */
	rooms: Room[];
	measures: Measure[];
	/** Seen at an angle, and nobody has said that it can be measured all the same. */
	tilted: boolean;
	/** The drawing's width over its height; null until a browser has seen it. */
	ratio: number | null;
	/** All but the picture itself is turned left to right, as the app shows it. */
	mirrored: boolean;
	/** The furniture that is drawn on it from the start, which is hidden. */
	drawn: Room[];
	/** Where the household's own stand, by the piece's id. */
	places: Record<string, Place>;
};

export type HomeToCompare = {
	id: string;
	name: string;
	/** What the ad says, in m². */
	size: number | null;
	plans: PlanToCompare[];
};

/** What a drawing lacks to be shown to scale; null when it has it all. */
export function lackOf(
	plan: Pick<PlanToCompare, 'scale' | 'measures' | 'rooms' | 'tilted'>
): 'tilted' | 'scale' | 'rooms' | null {
	if (plan.tilted) return 'tilted';
	if (!plan.scale && plan.measures.length === 0) return 'scale';
	return plan.rooms.length === 0 ? 'rooms' : null;
}

/** Whether a home has a drawing with rooms and a scale. */
export const isMeasured = ({ plans }: Pick<HomeToCompare, 'plans'>) =>
	plans.some((plan) => lackOf(plan) === null);

const roomNames = ({ rooms }: PlanToCompare) =>
	rooms
		.map(({ name }) => name.toLocaleLowerCase())
		.sort()
		.join('|');

/**
 * The drawings to show of a home: all with rooms and a scale, as they may be its floors, but one
 * of two with the same rooms, which are one floor drawn twice; the one with most furniture on it.
 * A home without any shows its first. `left` are the others that may be a floor of their own.
 */
export function plansToShow(plans: PlanToCompare[]): {
	shown: PlanToCompare[];
	left: PlanToCompare[];
} {
	const measured = plans.filter((plan) => lackOf(plan) === null);
	if (measured.length === 0) return { shown: plans.slice(0, 1), left: [] };
	const furnished = (plan: PlanToCompare) => Object.keys(plan.places).length;
	const shown = measured.filter((plan, i) =>
		measured.every(
			(other, j) =>
				i === j ||
				roomNames(other) !== roomNames(plan) ||
				furnished(other) < furnished(plan) ||
				(furnished(other) === furnished(plan) && j > i)
		)
	);
	const known = shown.map(roomNames);
	return {
		shown,
		left: plans.filter(
			(plan) => lackOf(plan) !== null && !(plan.rooms.length > 0 && known.includes(roomNames(plan)))
		)
	};
}

export type Box = { x1: number; y1: number; x2: number; y2: number };
export type Standing = { piece: Furniture; place: Place };

/** A drawing whose scale and shape are known. */
export type ScaledPlan = Pick<CorrectedPlan, 'rooms' | 'measured'> & {
	drawingCm: number;
	ratio: number;
	pieces: Standing[];
	/** The part of the drawing that is shown, as shares of it, and its size in reality. */
	part: Box;
	widthCm: number;
	heightCm: number;
};

/** So much is shown around the rooms: their walls, and a balcony's edge. */
const AROUND_CM = 60;

/** The drawing as what is measured makes it; null while its shape or scale is not known. */
export function scaledPlan(
	plan: PlanToCompare,
	ratio: number | null,
	furniture: Furniture[]
): ScaledPlan | null {
	if (!ratio || lackOf(plan)) return null;
	const { drawingCm, rooms, measured } = correctPlan(plan.rooms, plan.measures, plan.scale, ratio);
	if (!drawingCm) return null;
	const pieces = furniture.flatMap((piece) => {
		const place = plan.places[piece.id];
		return place ? [{ piece, place }] : [];
	});
	// The page around the home would make both homes small: only the home is shown.
	const boxes: Box[] = [
		...rooms,
		...pieces.map(({ piece, place }) => {
			const half = reach(piece, place.turn, drawingCm, ratio);
			return {
				x1: place.x - half.x,
				y1: place.y - half.y,
				x2: place.x + half.x,
				y2: place.y + half.y
			};
		})
	];
	const [x, y] = [AROUND_CM / drawingCm, (AROUND_CM / drawingCm) * ratio];
	// No farther than the drawing goes, unless a balcony is outside it.
	const from = (at: number, by: number) => Math.min(at, Math.max(0, at - by));
	const to = (at: number, by: number) => Math.max(at, Math.min(1, at + by));
	const part = {
		x1: from(Math.min(...boxes.map(({ x1 }) => x1)), x),
		y1: from(Math.min(...boxes.map(({ y1 }) => y1)), y),
		x2: to(Math.max(...boxes.map(({ x2 }) => x2)), x),
		y2: to(Math.max(...boxes.map(({ y2 }) => y2)), y)
	};
	return {
		rooms,
		measured,
		drawingCm,
		ratio,
		pieces,
		part,
		widthCm: (part.x2 - part.x1) * drawingCm,
		heightCm: ((part.y2 - part.y1) * drawingCm) / ratio
	};
}

/** What the largest drawing needs. All are drawn as shares of it, and so to one scale. */
export function commonFrame(plans: Pick<ScaledPlan, 'widthCm' | 'heightCm'>[]) {
	return {
		widthCm: Math.max(...plans.map(({ widthCm }) => widthCm)),
		heightCm: Math.max(...plans.map(({ heightCm }) => heightCm))
	};
}

/** The floor that a piece stands on, in m²; none for a rug, and an L for a corner sofa. */
export function footprint(piece: Furniture): number {
	if (isRug(piece.name)) return 0;
	const { long, short } = cornerParts(piece, -1);
	const cm2 = isCornerSofa(piece)
		? long.w * long.d + short.w * short.d
		: piece.width_cm * piece.depth_cm;
	return cm2 / 10_000;
}

// ---- The table ----

const KINDS = [
	'living',
	'kitchen',
	'dining',
	'bedroom',
	'bath',
	'toilet',
	'laundry',
	'hall',
	'storage',
	'outside'
] as const;
type Kind = (typeof KINDS)[number];

const kindLabel: Record<Kind, () => string> = {
	living: m.compare_plans_living,
	kitchen: m.compare_plans_kitchen,
	dining: m.compare_plans_dining,
	bedroom: m.compare_plans_bedroom,
	bath: m.compare_plans_bath,
	toilet: m.compare_plans_toilet,
	laundry: m.compare_plans_laundry,
	hall: m.compare_plans_hall,
	storage: m.compare_plans_storage,
	outside: m.compare_plans_outside
};

/** In the order that decides what a room with two names, such as "Kök/vardagsrum", mostly is. */
const DRY: [Kind, RegExp][] = [
	['living', /vardag|allrum|living|\bv\.?rum|storstuga|sällskap/i],
	['storage', /klädk|klädv|\bklk|förråd|\bfrd|closet|storage|garderob|skafferi|pantry/i],
	['kitchen', /kök|kitchen|pentry|kokvrå/i],
	['dining', /matrum|matplats|matsal|dining/i],
	['bedroom', /sov|bedroom|alkov|gästrum|guest room|barnrum/i],
	['hall', /hall|entré|entre|entry|passage|korridor|kapprum/i]
];
const BATH = /\b(bad|dusch|bath|shower)/i;
const LAUNDRY = /tvätt|laundry/i;

/** What a room is used for, the most telling first; empty when its name does not say. */
export function kindsOf(name: string): Kind[] {
	if (isBalcony(name)) return ['outside'];
	if (isWetRoom(name)) {
		return [BATH.test(name) ? 'bath' : LAUNDRY.test(name) ? 'laundry' : 'toilet'];
	}
	return DRY.filter(([, words]) => words.test(name)).map(([kind]) => kind);
}

/** "Sovrum 2" is a "Sovrum": the number only tells it from the others on its own drawing. */
const bare = (name: string) => name.replace(/\s*\d+$/, '').trim() || name;
const alike = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

export type RoomCell = {
	/** The drawing's own name, when it says something else than the row does. */
	name: string | null;
	size: string;
	/** In m². */
	area: number;
	/** What stands in it, by name. */
	pieces: string[];
};
/** `within` is the room that this one is a part of, as a kitchen in a living room. */
export type PlanCell = RoomCell | { within: string } | null;
export type PlanRow = { key: string; label: string; cells: PlanCell[] };

export type FloorSum = {
	/** The rooms' floor in m², without balconies; null when the home could not be measured. */
	floor: number | null;
	/** The same with the floor of all the furniture that comes along taken away. */
	free: number | null;
	/** The pieces that come along and stand nowhere in the home. */
	unplaced: string[];
	/** Any piece stands on its drawings. */
	furnished: boolean;
};

type MeasuredRoom = RoomCell & { own: string; kinds: Kind[]; outside: boolean };

function roomsIn(plans: ScaledPlan[]): MeasuredRoom[] {
	return plans.flatMap(({ rooms, measured, drawingCm, ratio, pieces }) =>
		rooms.map((room, i) => {
			const { width, depth } = roomCm(room, drawingCm, ratio);
			return {
				own: room.name,
				name: null,
				kinds: kindsOf(room.name),
				outside: isOutside(room.name),
				size: sizeText(room, drawingCm, ratio, measured[i]),
				area: (width * depth) / 10_000,
				pieces: pieces
					.filter(({ place }) => roomAt(place, rooms) === room)
					.map(({ piece }) => piece.name)
			};
		})
	);
}

const largestFirst = (a: MeasuredRoom, b: MeasuredRoom) => b.area - a.area;

/**
 * The rooms of the homes, those of the same kind on the same row and the largest of them first.
 * A room whose name says no kind is matched by its name.
 */
export function roomRows(homes: ScaledPlan[][]): PlanRow[] {
	const all = homes.map(roomsIn);
	const others = [
		...new Map(
			all
				.flat()
				.filter(({ kinds }) => kinds.length === 0)
				.map(({ own }) => [bare(own).toLocaleLowerCase(), bare(own)])
		).values()
	];
	const groups = [
		...KINDS.map((kind) => ({
			key: kind,
			label: kindLabel[kind](),
			isIn: ({ kinds }: MeasuredRoom) => kinds[0] === kind,
			isPartOf: ({ kinds }: MeasuredRoom) => kinds.indexOf(kind) > 0
		})),
		...others.map((name) => ({
			key: `other-${name}`,
			label: name,
			isIn: ({ kinds, own }: MeasuredRoom) => kinds.length === 0 && alike(bare(own), name),
			isPartOf: () => false
		}))
	];
	return groups.flatMap(({ key, label, isIn, isPartOf }) => {
		const rooms = all.map((home) => home.filter(isIn).toSorted(largestFirst));
		const most = Math.max(...rooms.map(({ length }) => length));
		return Array.from({ length: most }, (_, n): PlanRow => {
			const cells = rooms.map((home, i): PlanCell => {
				const room = home[n];
				if (room) {
					const { own, size, area, pieces } = room;
					return { name: alike(bare(own), label) ? null : own, size, area, pieces };
				}
				// An open kitchen is not missing: it is in the living room.
				const whole = home.length === 0 && n === 0 ? all[i].find(isPartOf) : undefined;
				return whole ? { within: whole.own } : null;
			});
			return { key: `${key}-${n}`, label: most > 1 ? `${label} ${n + 1}` : label, cells };
		});
	});
}

/** How much floor a home has, and how much is left beside the furniture. */
export function floorSum(plans: ScaledPlan[], furniture: Furniture[]): FloorSum {
	const standing = new Set<string>();
	/** What stands only on a balcony takes no floor in the rooms. */
	const outside = new Set<string>();
	const inside = new Set<string>();
	for (const { rooms, pieces } of plans) {
		for (const { piece, place } of pieces) {
			standing.add(piece.id);
			const room = roomAt(place, rooms);
			(room && isOutside(room.name) ? outside : inside).add(piece.id);
		}
	}
	const floor = roomsIn(plans)
		.filter(({ outside }) => !outside)
		.reduce((sum, { area }) => sum + area, 0);
	// Also what is not placed yet: else the home where less is placed would look roomier.
	const taken = furniture
		.filter(({ id }) => inside.has(id) || !outside.has(id))
		.reduce((sum, piece) => sum + footprint(piece), 0);
	return {
		floor: plans.length > 0 ? floor : null,
		free: plans.length > 0 ? Math.max(0, floor - taken) : null,
		unplaced: furniture.filter(({ id }) => !standing.has(id)).map(({ name }) => name),
		furnished: standing.size > 0
	};
}

/** So much more than the ad says may be how the walls were drawn; beyond it the scale is doubted. */
const MORE_THAN_AD = 1.05;

/** The rooms add up to more floor than the whole home has, so its scale is probably wrong. */
export const isLargerThanAd = (floor: number | null, size: number | null) =>
	floor !== null && size !== null && size > 0 && floor > size * MORE_THAN_AD;

/** Square metres with one decimal: more would promise what a drawing cannot. */
export const areaText = (m2: number) =>
	m.compare_plans_area({
		area: m2.toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
	});

// ---- Which two ----

/** The parameter with the two homes that are shown, when more were compared. */
export const PAIR_PARAM = 'show';

export type Pair = [string, string];

/** Every two of the homes. */
export const pairsOf = (ids: string[]): Pair[] =>
	ids.flatMap((a, i) => ids.slice(i + 1).map((b): Pair => [a, b]));

/** The two that the address asks for, else the first two that can be drawn to scale. */
export function pairToShow(
	value: string | null,
	homes: Pick<HomeToCompare, 'id' | 'plans'>[]
): Pair | null {
	const pairs = pairsOf(homes.map(({ id }) => id));
	const measured = new Set(homes.filter(isMeasured).map(({ id }) => id));
	return (
		pairs.find((pair) => pair.join(',') === value) ??
		pairs.find((pair) => pair.every((id) => measured.has(id))) ??
		pairs[0] ??
		null
	);
}
