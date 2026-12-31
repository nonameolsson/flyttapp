// The furniture plan for the day of the move, on paper (spec 7.21, 7.19): which number each piece
// gets, the lists per room, and where on the drawing the numbers go so that they can be read.
// Pure: src/lib/server/plan-print.ts loads it and src/lib/server/plan-pdf.ts draws it.
import { roomAt, type Furniture, type Place, type PlanScale, type Room } from '#lib/furniture.ts';

/** One of the home's drawings with what stands on it. */
export type PlanToPrint = {
	url: string;
	scale: PlanScale;
	rooms: Room[];
	/** The furniture that is drawn on it from the start, which is hidden. */
	drawn: Room[];
	/** Where the household's own stand, by the piece's id. */
	places: ReadonlyMap<string, Place>;
};

export type Numbered = { number: number; piece: Furniture; place: Place };
/** `name` is null for what stands outside every room. */
export type RoomList = { name: string | null; pieces: Numbered[] };

export type PrintedPlan = Omit<PlanToPrint, 'places'> & { pieces: Numbered[] };

export type FurnishingPrint = {
	plans: PrintedPlan[];
	/** Every room in the order of the plans, also those with nothing in them. */
	rooms: RoomList[];
	/** What stands on none of the drawings. */
	unplaced: Furniture[];
};

/**
 * Whether there is anything to print: 'none' without a scale, 'empty' while no
 * piece stands on a drawing that has one.
 */
export type FurnishingState = 'none' | 'empty' | 'ready';

export function furnishingState(
	plans: readonly { url: string }[],
	scales: readonly { plan_url: string }[],
	places: readonly { plan_url: string }[]
): FurnishingState {
	const measured = plans.filter(({ url }) => scales.some((scale) => scale.plan_url === url));
	if (measured.length === 0) return 'none';
	return measured.some(({ url }) => places.some((place) => place.plan_url === url))
		? 'ready'
		: 'empty';
}

/**
 * How a PDF turned out: the page cannot see it for a download that the browser
 * makes itself, so the server leaves a cookie with the page's own name for it.
 */
export const PRINT_COOKIE = 'print_outcome';
const ASK = /^[\w-]{1,64}$/;

export function printCookie(ask: string | null, outcome: 'done' | 'failed'): string | null {
	return ask && ASK.test(ask) ? `${ask}.${outcome}` : null;
}

export function printOutcome(cookies: string, ask: string): 'done' | 'failed' | null {
	const value = cookies
		.split('; ')
		.find((cookie) => cookie.startsWith(`${PRINT_COOKIE}=`))
		?.slice(PRINT_COOKIE.length + 1);
	if (value === `${ask}.done`) return 'done';
	return value === `${ask}.failed` ? 'failed' : null;
}

/** The names with a number after those that come more than once: "Sovrum 1", "Sovrum 2". */
export function apart(names: readonly string[]): string[] {
	const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
	return names.map((name, i) =>
		names.filter((other) => same(name, other)).length === 1
			? name
			: `${name} ${names.slice(0, i + 1).filter((other) => same(name, other)).length}`
	);
}

/** From the top of the drawing and down, and from the left where they stand side by side. */
const ROW = 0.05;
const byPlace = (a: { place: Place }, b: { place: Place }) =>
	Math.round(a.place.y / ROW) - Math.round(b.place.y / ROW) ||
	a.place.x - b.place.x ||
	a.place.y - b.place.y;

/** Numbers every placed piece, room by room, so that a room's numbers follow on each other. */
export function numberFurniture(
	plans: readonly PlanToPrint[],
	furniture: readonly Furniture[]
): FurnishingPrint {
	const names = apart(plans.flatMap(({ rooms }) => rooms.map(({ name }) => name)));
	const lists: RoomList[] = [];
	const outside: Numbered[] = [];
	let named = 0;
	let number = 0;
	const printed = plans.map(({ places, ...plan }): PrintedPlan => {
		const rooms = plan.rooms.map((room) => ({ ...room, name: names[named++] }));
		const standing = furniture
			.flatMap((piece) => {
				const place = places.get(piece.id);
				return place ? [{ piece, place, room: roomAt(place, rooms) }] : [];
			})
			.sort(byPlace);
		const pieces: Numbered[] = [];
		for (const room of [...rooms, null]) {
			const inRoom = standing
				.filter((one) => one.room === room)
				.map(({ piece, place }) => ({ number: ++number, piece, place }));
			pieces.push(...inRoom);
			if (room) lists.push({ name: room.name, pieces: inRoom });
			else outside.push(...inRoom);
		}
		return { ...plan, rooms, pieces };
	});
	return {
		plans: printed,
		rooms: outside.length > 0 ? [...lists, { name: null, pieces: outside }] : lists,
		unplaced: furniture.filter(({ id }) => !plans.some(({ places }) => places.has(id)))
	};
}

// ---------------------------------------------------------------------------
// On the paper. All in points, with y down from the top.
// ---------------------------------------------------------------------------

export type Spot = { x: number; y: number };
export type Size = { width: number; height: number };
/** A piece as it is drawn: its middle, its sides and its turn in degrees clockwise. */
export type Shape = Spot & Size & { turn: number };
export type Box = { x1: number; y1: number; x2: number; y2: number };

/** A place inside a turned piece, given from its middle along its own sides. */
export function onShape({ x, y, turn }: Shape, along: Spot): Spot {
	const angle = (turn * Math.PI) / 180;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	return { x: x + along.x * cos - along.y * sin, y: y + along.x * sin + along.y * cos };
}

/** The four corners, from the top left as it stood before it was turned: the first two are its back. */
export const cornersOf = (shape: Shape): Spot[] =>
	[
		[-1, -1],
		[1, -1],
		[1, 1],
		[-1, 1]
	].map(([x, y]) => onShape(shape, { x: (x * shape.width) / 2, y: (y * shape.height) / 2 }));

const boxAt = ({ x, y }: Spot, { width, height }: Size): Box => ({
	x1: x - width / 2,
	y1: y - height / 2,
	x2: x + width / 2,
	y2: y + height / 2
});
const cornersOfBox = ({ x1, y1, x2, y2 }: Box): Spot[] => [
	{ x: x1, y: y1 },
	{ x: x2, y: y1 },
	{ x: x2, y: y2 },
	{ x: x1, y: y2 }
];
const meet = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const inside = (inner: Box, outer: Box) =>
	inner.x1 >= outer.x1 && inner.y1 >= outer.y1 && inner.x2 <= outer.x2 && inner.y2 <= outer.y2;

/** Whether two shapes with straight sides share any space: no line can be drawn between them. */
function touching(a: Spot[], b: Spot[]): boolean {
	return [a, b].every((shape) =>
		shape.every((from, i) => {
			const to = shape[(i + 1) % shape.length];
			const across = { x: from.y - to.y, y: to.x - from.x };
			const reach = (corners: Spot[]) => {
				const along = corners.map(({ x, y }) => x * across.x + y * across.y);
				return [Math.min(...along), Math.max(...along)];
			};
			const [[a1, a2], [b1, b2]] = [reach(a), reach(b)];
			return a1 < b2 && b1 < a2;
		})
	);
}

const encloses = (shape: Shape, box: Box) => {
	const back: Shape = { x: 0, y: 0, width: 0, height: 0, turn: -shape.turn };
	return cornersOfBox(box).every(({ x, y }) => {
		const own = onShape(back, { x: x - shape.x, y: y - shape.y });
		return Math.abs(own.x) <= shape.width / 2 && Math.abs(own.y) <= shape.height / 2;
	});
};

/** Where a number goes; `to` is on its piece when it stands beside it. */
export type Label = Spot & { to: Spot | null };

/** Tries across a piece, its middle first. */
const TRIES = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75];
const WITHIN = TRIES.flatMap((x) => TRIES.map((y) => ({ x, y }))).sort(
	(a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)
);
const AROUND = 24;
const STEP = 4;

/**
 * Where each piece's number goes, none on top of another: in the middle of the
 * piece, else elsewhere on it, clear of smaller pieces that stand on it. A piece
 * too small for its number gets it beside it, and a line is then drawn to it
 * (`to`), which ends where the piece itself is seen.
 */
export function placeLabels(
	shapes: readonly Shape[],
	labels: readonly Size[],
	area: Size
): Label[] {
	const page: Box = { x1: 0, y1: 0, x2: area.width, y2: area.height };
	const outlines = shapes.map(cornersOf);
	const sizeOf = (i: number) => shapes[i].width * shapes[i].height;
	const placed: (Spot & { beside: boolean })[] = [];
	const taken: Box[] = [];
	// The small ones first: they have the least room to choose from.
	const order = shapes.map((_, i) => i).sort((a, b) => sizeOf(a) - sizeOf(b) || a - b);

	for (const i of order) {
		const shape = shapes[i];
		const free = (at: Spot) => {
			const box = boxAt(at, labels[i]);
			return inside(box, page) && !taken.some((other) => meet(box, other));
		};
		const covers = (at: Spot, others: number[]) => {
			const corners = cornersOfBox(boxAt(at, labels[i]));
			return others.some((other) => touching(corners, outlines[other]));
		};
		const others = order.filter((other) => other !== i);
		const onTop = order.slice(0, order.indexOf(i));
		const own = WITHIN.map(({ x, y }) =>
			onShape(shape, { x: (x * shape.width) / 2, y: (y * shape.height) / 2 })
		).filter((at) => encloses(shape, boxAt(at, labels[i])) && free(at));

		let spot: (Spot & { beside: boolean }) | null = null;
		const within = own.find((at) => !covers(at, onTop));
		if (within) spot = { ...within, beside: false };
		// Beside it on clear floor and close by, else anywhere close, else as near as there is space.
		const near = Math.max(shape.width, shape.height) / 2 + 60;
		const far = Math.hypot(area.width, area.height);
		for (const { reach, avoid } of [
			{ reach: near, avoid: order },
			{ reach: far, avoid: [i] }
		]) {
			for (let away = STEP; !spot && away <= reach; away += STEP) {
				for (let turn = 0; !spot && turn < AROUND; turn++) {
					const angle = (turn / AROUND) * 2 * Math.PI;
					const at = { x: shape.x + Math.cos(angle) * away, y: shape.y + Math.sin(angle) * away };
					if (free(at) && !covers(at, avoid)) spot = { ...at, beside: true };
				}
			}
			// On the piece, although another stands there, is better than far away.
			if (!spot && own[0] && others.length > 0) spot = { ...own[0], beside: false };
		}
		spot ??= { x: shape.x, y: shape.y, beside: false };
		placed[i] = spot;
		taken.push(boxAt(spot, labels[i]));
	}
	return placed.map(({ x, y, beside }, i) => {
		if (!beside) return { x, y, to: null };
		const shape = shapes[i];
		const smaller = order.slice(0, order.indexOf(i));
		const seen = WITHIN.map((at) =>
			onShape(shape, { x: (at.x * shape.width) / 2, y: (at.y * shape.height) / 2 })
		).find((at) => {
			const dot = boxAt(at, { width: 4, height: 4 });
			return (
				!taken.some((label) => meet(dot, label)) &&
				!smaller.some((other) => touching(cornersOfBox(dot), outlines[other]))
			);
		});
		return { x, y, to: seen ?? { x: shape.x, y: shape.y } };
	});
}

/** Where a room's name goes: in the room, clear of the numbers and, if it can be, of the furniture. */
export function placeName(
	room: Box,
	name: Size,
	shapes: readonly Shape[],
	taken: readonly (Spot & Size)[]
): Spot {
	const half = { x: name.width / 2 + 2, y: name.height / 2 + 2 };
	const [w, h] = [room.x2 - room.x1 - 2 * half.x, room.y2 - room.y1 - 2 * half.y];
	const middle = { x: (room.x1 + room.x2) / 2, y: (room.y1 + room.y2) / 2 };
	const spots: Spot[] = [];
	const [across, down] = [6, 16];
	for (let j = 0; j <= down; j++) {
		for (let i = 0; i <= across; i++) {
			spots.push({
				x: w <= 0 ? middle.x : room.x1 + half.x + (w * i) / across,
				y: h <= 0 ? middle.y : room.y1 + half.y + (h * j) / down
			});
		}
	}
	const clear = spots.filter(
		(at) => !taken.some((label) => meet(boxAt(at, name), boxAt(label, label)))
	);
	const outlines = shapes.map(cornersOf);
	return (
		clear.find((at) => {
			const corners = cornersOfBox(boxAt(at, name));
			return !outlines.some((outline) => touching(corners, outline));
		}) ??
		clear[0] ??
		spots[0]
	);
}

// ---------------------------------------------------------------------------
// The drawing's picture
// ---------------------------------------------------------------------------

/** Lighter than this is paper. */
const PAPER = 245;
/** So much of the paper is left around what is drawn, as a share of its longest side. */
const EDGE = 0.01;

/**
 * The part of the picture that anything is drawn on, in whole pixels, so that a
 * plan with wide empty edges becomes as large as the paper allows.
 */
export function drawnPart(grey: Uint8Array, { width, height }: Size): Box {
	let [x1, y1, x2, y2] = [width, height, 0, 0];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (grey[y * width + x] >= PAPER) continue;
			if (x < x1) x1 = x;
			if (x >= x2) x2 = x + 1;
			if (y < y1) y1 = y;
			y2 = y + 1;
		}
	}
	if (x2 <= x1) return { x1: 0, y1: 0, x2: width, y2: height };
	const edge = Math.round(Math.max(width, height) * EDGE);
	return {
		x1: Math.max(0, x1 - edge),
		y1: Math.max(0, y1 - edge),
		x2: Math.min(width, x2 + edge),
		y2: Math.min(height, y2 + edge)
	};
}

/** So wide an empty band is the edge of what belongs together, as a share of the longest side. */
const GAP = 0.03;
/** The home is only cut out of a page that it takes up less than this share of. */
const MOST = 0.5;

/**
 * The part of the picture to print. A plan that is a page from a landlord often
 * has the home as a small drawing among texts: it is then cut out, with all that
 * is drawn close to it, such as a balcony. `keep` is what must be on the paper,
 * the rooms and the furniture, in pixels.
 */
export function partToPrint(grey: Uint8Array, size: Size, keep: readonly Box[]): Box {
	const { width, height } = size;
	const all = drawnPart(grey, size);
	if (keep.length === 0) return all;
	const around = (boxes: readonly Box[]): Box => ({
		x1: Math.max(0, Math.floor(Math.min(...boxes.map(({ x1 }) => x1)))),
		y1: Math.max(0, Math.floor(Math.min(...boxes.map(({ y1 }) => y1)))),
		x2: Math.min(width, Math.ceil(Math.max(...boxes.map(({ x2 }) => x2)))),
		y2: Math.min(height, Math.ceil(Math.max(...boxes.map(({ y2 }) => y2))))
	});
	const gap = Math.round(Math.max(width, height) * GAP);
	let home = around(keep);
	const wider = (box: Box) =>
		around([{ x1: box.x1 - gap, y1: box.y1 - gap, x2: box.x2 + gap, y2: box.y2 + gap }]);
	// Out to the farthest line within the band around it, until the band is empty.
	for (;;) {
		const band = wider(home);
		const next = { ...home };
		for (let y = band.y1; y < band.y2; y++) {
			for (let x = band.x1; x < band.x2; x++) {
				if (x >= next.x1 && x < next.x2 && y >= next.y1 && y < next.y2) {
					x = next.x2 - 1;
					continue;
				}
				if (grey[y * width + x] >= PAPER) continue;
				next.x1 = Math.min(next.x1, x);
				next.y1 = Math.min(next.y1, y);
				next.x2 = Math.max(next.x2, x + 1);
				next.y2 = Math.max(next.y2, y + 1);
			}
		}
		const same = next.x1 === home.x1 && next.y1 === home.y1;
		if (same && next.x2 === home.x2 && next.y2 === home.y2) break;
		home = next;
	}
	const area = ({ x1, y1, x2, y2 }: Box) => (x2 - x1) * (y2 - y1);
	const cut = wider(home);
	return area(cut) < area(all) * MOST ? cut : around([all, ...keep]);
}
