import { cornerParts, isCornerSofa, type Arm } from '#lib/corner-sofa.ts';
import {
	byDrawing,
	reach,
	roomAt,
	type Furniture,
	type Place,
	type Point,
	type Room
} from '#lib/furniture.ts';
import { hasBack, shapeOf, wallFaces, type Flat, type HomeModel } from '#lib/plan-model.ts';

/**
 * Ways to furnish a room with the household's own furniture (spec 7.21). Rules, not AI: pieces
 * are tried along the walls and beside each other, what breaks a rule is dropped, and the rest
 * gets points. Pure and without chance or clock, so the same room and pieces always give the
 * same suggestions. It works in cm from the room's top left corner.
 */

/**
 * The floor that people need, in cm. From the drawings in the consultation draft of Swedish
 * Standard SS 91 42 21 (housing design, interior dimensions), the lowest of its three levels, as
 * rooms in older homes seldom reach the others:
 * https://tilrf.se/wp-content/uploads/2024/04/ftSS-914221_2019.pdf (tables 1 to 5).
 * What is said to be our own choice is not in it.
 */
export const MEASURES = {
	/** Our own choice, from issue #348: the standard has 80 past furniture. About, as `CELL` is 10. */
	walk: 70,
	/** Our own choice: a door's leaf (about 80) opens over it, and one can step in. */
	doorDepth: 80,
	besideBed: 70,
	endOfBed: 70,
	/** In front of a sofa or an armchair; a coffee table may stand in it. */
	sofaFront: 60,
	/** The least between a sofa and its coffee table is 25; this is a little more. */
	coffeeTable: 35,
	/** From the edge of a table to what is behind the chairs. */
	tableSide: 80,
	deskFront: 80,
	shelfFront: 80,
	/** Along the table's edge for each chair. */
	chairWidth: 55
} as const;

/** Furniture stands this far from walls and other pieces, so that rounding never makes them overlap. */
const APART = 0.5;
const EPS = 1e-6;
/** The squares that walking is tried on. */
const CELL = 10;
/** Furniture higher than this is not put in front of a window. */
const TALL_M = 1.2;
/** So much of a back must have a wall behind it. */
const BACKED = 0.7;
/** More than this is too much to work out, and too much for a room. */
export const MAX_PIECES = 24;

type Box = { x1: number; y1: number; x2: number; y2: number };
/** The room's sides in the order that a turn of 90° goes through them. */
const SIDES = ['up', 'right', 'down', 'left'] as const;
export type Side = (typeof SIDES)[number];
type Quarter = 0 | 1 | 2 | 3;

export type PieceIn = Pick<Furniture, 'id' | 'name' | 'width_cm' | 'depth_cm'>;

export type Space = {
	width: number;
	depth: number;
	/** What a piece can have its back to: each wall's parts, and whether there is a window above it. */
	walls: { side: Quarter; from: number; to: number; window: boolean }[];
	/** The floor in front of each door, which is kept free. */
	doors: { side: Quarter; box: Box }[];
	/** Where the room is open to the next, without a door. */
	openings: Box[];
	/** Built-in wardrobes, the kitchen's worktops and what belongs to another room. */
	taken: Box[];
	/** The floor in front of built-in wardrobes and worktops. */
	fronts: Box[];
	/** Furniture that stays where it stands. */
	fixed: { id: string; name: string; box: Box }[];
	/** Where the kitchen's or bathroom's own things stand is not known, so nor is the free floor. */
	unknown?: boolean;
};

type Role =
	| 'bed'
	| 'sofa'
	| 'armchair'
	| 'chair'
	| 'coffee'
	| 'nightstand'
	| 'desk'
	| 'table'
	| 'rug'
	| 'lamp'
	| 'tv'
	| 'storage'
	| 'loose';

function roleOf(name: string): Role {
	if (/fåtölj|armchair/i.test(name)) return 'armchair';
	if (/soffbord|coffee table/i.test(name)) return 'coffee';
	if (/nattduk|nattygs|sängbord|bedside|nightstand/i.test(name)) return 'nightstand';
	const [shape] = shapeOf(name);
	if (shape !== 'box' && shape !== 'table') return shape;
	if (/skriv(bord)?|\bdesk/i.test(name) && shape === 'table') return 'desk';
	if (shape === 'table') return 'table';
	if (/\btv(?![a-zåäö])/i.test(name)) return 'tv';
	if (/pall|stool|puff|sidobord|side table|bordslampa|table lamp/i.test(name)) return 'loose';
	return 'storage';
}

/** What the others are placed by goes first, and large before small. */
const ORDER: Role[] = [
	'bed',
	'sofa',
	'table',
	'desk',
	'storage',
	'tv',
	'nightstand',
	'coffee',
	'armchair',
	'chair',
	'loose',
	'lamp',
	'rug'
];

type Piece = PieceIn & {
	role: Role;
	/** Quarter turns from what is up on the drawing to the side that goes against a wall. */
	back: 0 | 3;
	tall: boolean;
	area: number;
	/** An L: a corner sofa. */
	corner: boolean;
};

const prepared = (piece: PieceIn): Piece => ({
	...piece,
	role: roleOf(piece.name),
	// What has no back of its own stands with a long side to the wall.
	back: !hasBack(piece.name) && piece.depth_cm > piece.width_cm ? 3 : 0,
	tall: shapeOf(piece.name)[1] > TALL_M && roleOf(piece.name) !== 'lamp',
	area: piece.width_cm * piece.depth_cm,
	corner: isCornerSofa(piece)
});

const sizeAt = (piece: Piece, turn: Quarter): [number, number] =>
	turn % 2 === 0 ? [piece.width_cm, piece.depth_cm] : [piece.depth_cm, piece.width_cm];
const turnFor = (piece: Piece, side: Quarter) => ((side + 4 - piece.back) % 4) as Quarter;
const opposite = (side: Quarter) => ((side + 2) % 4) as Quarter;

const areaOf = (box: Box) => Math.max(0, box.x2 - box.x1) * Math.max(0, box.y2 - box.y1);
const shared = (a: Box, b: Box) =>
	Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) *
	Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
const overlap = (a: Box, b: Box) =>
	a.x1 < b.x2 - EPS && b.x1 < a.x2 - EPS && a.y1 < b.y2 - EPS && b.y1 < a.y2 - EPS;
const middle = (box: Box): Point => ({ x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 });
const boxOn = ({ x, y }: Point, [w, d]: [number, number]): Box => ({
	x1: x - w / 2,
	y1: y - d / 2,
	x2: x + w / 2,
	y2: y + d / 2
});
/** The floor outside one side of a box, so far out. */
function outside(box: Box, side: Quarter, far: number): Box {
	if (side === 0) return { ...box, y1: box.y1 - far, y2: box.y1 };
	if (side === 1) return { ...box, x1: box.x2, x2: box.x2 + far };
	if (side === 2) return { ...box, y1: box.y2, y2: box.y2 + far };
	return { ...box, x1: box.x1 - far, x2: box.x1 };
}
/** A box of a size beside another, `gap` out from its side and `along` from its middle. */
function beside(box: Box, side: Quarter, [w, d]: [number, number], gap: number, along = 0): Box {
	const at = middle(box);
	if (side === 0) return boxOn({ x: at.x + along, y: box.y1 - gap - d / 2 }, [w, d]);
	if (side === 1) return boxOn({ x: box.x2 + gap + w / 2, y: at.y + along }, [w, d]);
	if (side === 2) return boxOn({ x: at.x + along, y: box.y2 + gap + d / 2 }, [w, d]);
	return boxOn({ x: box.x1 - gap - w / 2, y: at.y + along }, [w, d]);
}

/** Floor in front of a piece; when it is vital, the piece is no use without most of it. */
type Need = { box: Box; worth: number; but: Role[]; vital?: boolean };
/** So much of what is vital may be stood on. */
const CROWDED = 0.4;

/** A piece where it is tried. */
type Stand = {
	piece: Piece;
	/** What it stands on; of a corner sofa the long part, which the rest is placed by. */
	box: Box;
	/** A corner sofa's short part, and the way one faces when sitting there. */
	short?: { box: Box; front: Quarter };
	turn: Quarter;
	/** The side of the room, and of the piece, that its back is to. */
	side: Quarter;
	/** Its back is against that wall. */
	backed: boolean;
	/** Points for where it stands by itself. */
	points: number;
	/** Floor that it needs, what may stand on it anyway, and what it is worth. */
	needs: Need[];
};

const partsOf = ({ box, short }: Stand): Box[] => (short ? [box, short.box] : [box]);
const around = ([first, ...rest]: Box[]): Box =>
	rest.reduce(
		(all, box) => ({
			x1: Math.min(all.x1, box.x1),
			y1: Math.min(all.y1, box.y1),
			x2: Math.max(all.x2, box.x2),
			y2: Math.max(all.y2, box.y2)
		}),
		first
	);
const covers = (stand: Stand, box: Box) => partsOf(stand).some((part) => overlap(part, box));
const covering = (stand: Stand, box: Box) =>
	partsOf(stand).reduce((sum, part) => sum + shared(part, box), 0);

type State = { stands: Stand[]; points: number; grid: Uint8Array };

const inside = (box: Box, { width, depth }: Space) =>
	box.x1 >= -EPS && box.y1 >= -EPS && box.x2 <= width + EPS && box.y2 <= depth + EPS;

/** The parts of a room's own floor that a piece may never stand on. */
const forbidden = (space: Space): Box[] => [...space.taken, ...space.doors.map(({ box }) => box)];

/** How much of a line along a wall has wall, and how much has a window. */
function behind(space: Space, side: Quarter, from: number, to: number) {
	let [wall, window] = [0, 0];
	for (const part of space.walls) {
		if (part.side !== side) continue;
		const length = Math.max(0, Math.min(to, part.to) - Math.max(from, part.from));
		wall += length;
		if (part.window) window += length;
	}
	return { wall: wall / (to - from), window: window / (to - from) };
}

const isAcross = (side: Quarter) => side % 2 === 1;
const along = (box: Box, side: Quarter) =>
	isAcross(side) ? ([box.y1, box.y2] as const) : ([box.x1, box.x2] as const);

/** Everywhere along the walls that is worth trying: corners, beside others, and evenly between. */
function byWalls(piece: Piece, space: Space, stands: Stand[]): Stand[] {
	const found: Stand[] = [];
	const others = [
		...forbidden(space),
		...space.fixed.map(({ box }) => box),
		...stands.filter((one) => one.piece.role !== 'rug').flatMap(partsOf)
	];
	for (const side of [0, 1, 2, 3] as const) {
		const turn = turnFor(piece, side);
		const [w, d] = sizeAt(piece, turn);
		const [length, thick] = isAcross(side) ? [d, w] : [w, d];
		const whole = isAcross(side) ? space.depth : space.width;
		const last = whole - length - APART;
		const across = isAcross(side) ? space.width : space.depth;
		if (last < APART - EPS || thick + 2 * APART > across + EPS) continue;
		const spots = [APART, last, (APART + last) / 2];
		for (let at = 25; at < last; at += 25) spots.push(at);
		for (const other of others) {
			const [from, to] = along(other, side);
			spots.push(to + APART, from - length - APART);
		}
		for (const at of new Set(spots.map((spot) => Math.round(spot * 10) / 10))) {
			if (at < APART - 0.05 || at > last + 0.05) continue;
			const near = side === 0 || side === 3 ? APART : across - APART - thick;
			const box = isAcross(side)
				? { x1: near, x2: near + thick, y1: at, y2: at + length }
				: { x1: at, x2: at + length, y1: near, y2: near + thick };
			const { wall, window } = behind(space, side, at, at + length);
			if (wall < BACKED || (piece.tall && window > 0)) continue;
			const isCorner = at < 2 || at > last - 2;
			const besides = others.some((other) => {
				const [from, to] = along(other, side);
				const touches = Math.abs(to - at) < 2 || Math.abs(from - at - length) < 2;
				return (
					touches &&
					overlap(
						other,
						isAcross(side)
							? { ...box, y1: at - 2, y2: at + length + 2 }
							: { ...box, x1: at - 2, x2: at + length + 2 }
					)
				);
			});
			const centred = 1 - Math.abs(at - last / 2) / Math.max(1, last / 2);
			const points =
				2 * wall +
				(piece.role === 'storage' ? (isCorner || besides ? 0.8 : 0) : 0) +
				(piece.role === 'lamp' ? (isCorner ? 1 : 0) : 0) +
				(piece.role === 'sofa' || piece.role === 'tv' ? 0.4 * centred : 0) +
				(piece.role === 'bed' ? -0.8 * window : 0) +
				(piece.role === 'desk' ? 0.8 * window : 0);
			found.push({ piece, box, turn, side, backed: true, points, needs: [] });
		}
	}
	return found;
}

/** A corner sofa in a box: its back to one side, and its short part by the next one. */
function bent(piece: Piece, whole: Box, side: Quarter, arm: Arm): Pick<Stand, 'box' | 'short'> {
	const { x, y } = middle(whole);
	const turned = ({ x: dx, y: dy, w, d }: { x: number; y: number; w: number; d: number }) => {
		const [cos, sin] = [[1, 0, -1, 0][side], [0, 1, 0, -1][side]];
		return boxOn(
			{ x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos },
			isAcross(side) ? [d, w] : [w, d]
		);
	};
	const { long, short } = cornerParts(piece, arm);
	const front = ((side + (arm < 0 ? 1 : 3)) % 4) as Quarter;
	return { box: turned(long), short: { box: turned(short), front } };
}

/** A corner sofa with both its backs to walls, in every corner and both ways round. */
function inCorners(piece: Piece, space: Space): Stand[] {
	return ([0, 1, 2, 3] as const).flatMap((side) =>
		([-1, 1] as const).flatMap((arm) => {
			const size = sizeAt(piece, turnFor(piece, side));
			const by = ((side + (arm < 0 ? 3 : 1)) % 4) as Quarter;
			const near = (one: Quarter) => side === one || by === one;
			const [x, y] = [
				near(3) ? APART : space.width - APART - size[0],
				near(0) ? APART : space.depth - APART - size[1]
			];
			const whole = { x1: x, y1: y, x2: x + size[0], y2: y + size[1] };
			if (!inside(whole, space)) return [];
			const walls = [side, by].map((one) => behind(space, one, ...along(whole, one)).wall);
			if (walls.some((wall) => wall < BACKED)) return [];
			const { box, short } = bent(piece, whole, side, arm);
			const points = walls[0] + walls[1] + 0.5;
			return [
				{ piece, box, short, turn: turnFor(piece, side), side, backed: true, points, needs: [] }
			];
		})
	);
}

/** Out on the floor, away from the walls. */
function onFloor(piece: Piece, space: Space, points: number, step = 40): Stand[] {
	const found: Stand[] = [];
	const free = !hasBack(piece.name);
	for (const turn of [0, 1, 2, 3] as const) {
		if (free && turn > 1) break;
		const [w, d] = sizeAt(piece, turn);
		const [x, y] = [space.width - w - 2 * APART, space.depth - d - 2 * APART];
		if (x < -EPS || y < -EPS) continue;
		const [columns, rows] = [Math.max(1, Math.round(x / step)), Math.max(1, Math.round(y / step))];
		for (let i = 0; i <= columns; i++) {
			for (let j = 0; j <= rows; j++) {
				const [x1, y1] = [APART + (x * i) / columns, APART + (y * j) / rows];
				const off = Math.hypot(i / columns - 0.5, j / rows - 0.5);
				const whole = { x1, y1, x2: x1 + w, y2: y1 + d };
				const side = ((turn + piece.back) % 4) as Quarter;
				// Its short part is drawn by the nearest wall.
				const gaps = [y1, space.width - x1 - w, space.depth - y1 - d, x1];
				const arm = gaps[(side + 3) % 4] <= gaps[(side + 1) % 4] ? -1 : 1;
				found.push({
					piece,
					...(piece.corner ? bent(piece, whole, side, arm) : { box: whole }),
					turn,
					side,
					backed: false,
					points: points - 0.6 * off,
					needs: []
				});
			}
		}
	}
	return found;
}

const at = (piece: Piece, box: Box, side: Quarter, points: number, backed = false): Stand => ({
	piece,
	box,
	turn: turnFor(piece, side),
	side,
	backed,
	points,
	needs: []
});

/** Where chairs stand at a table: side by side on the long sides first, then at the ends. */
function seats(table: Stand, chair: Piece): Stand[] {
	const { box, piece, side } = table;
	const isDesk = piece.role === 'desk';
	const [w, d] = [box.x2 - box.x1, box.y2 - box.y1];
	const sides: Quarter[] = isDesk ? [opposite(side)] : [0, 1, 2, 3];
	return sides.flatMap((to) => {
		const length = isAcross(to) ? d : w;
		const isLong = length >= Math.max(w, d) - EPS;
		const count = isDesk ? 1 : Math.max(1, Math.floor(length / MEASURES.chairWidth));
		const size = sizeAt(chair, turnFor(chair, to));
		// Side by side they may be wider than their place at the table.
		const wide = isAcross(to) ? size[1] : size[0];
		if (count > 1 && wide + APART > length / count) return [];
		return Array.from({ length: count }, (_, i) =>
			at(
				chair,
				beside(box, to, size, APART, ((i + 0.5) / count - 0.5) * length),
				to,
				3 + (isLong ? 0.4 : 0)
			)
		);
	});
}

/** A desk chair belongs at a desk, and any other at a table. */
const isOwn = (chair: Piece, table: Piece) =>
	(table.role === 'desk') === /kontor|skrivbord|desk|office/i.test(chair.name);

/** Where a piece belongs by what stands there already, such as a nightstand by the bed. */
function byOthers(piece: Piece, space: Space, stands: Stand[]): Stand[] {
	const of = (...roles: Role[]) => stands.filter((one) => roles.includes(one.piece.role));
	switch (piece.role) {
		case 'nightstand':
			return of('bed').flatMap((bed) => {
				const turn = turnFor(piece, bed.side);
				const size = sizeAt(piece, turn);
				return ([1, 3] as const).map((step) => {
					const side = ((bed.side + step) % 4) as Quarter;
					const box = beside(bed.box, side, size, APART);
					// In line with the head of the bed.
					const [bw, bd] = size;
					if (bed.side === 0) Object.assign(box, { y1: bed.box.y1, y2: bed.box.y1 + bd });
					if (bed.side === 2) Object.assign(box, { y1: bed.box.y2 - bd, y2: bed.box.y2 });
					if (bed.side === 3) Object.assign(box, { x1: bed.box.x1, x2: bed.box.x1 + bw });
					if (bed.side === 1) Object.assign(box, { x1: bed.box.x2 - bw, x2: bed.box.x2 });
					return at(piece, box, bed.side, 4, bed.backed);
				});
			});
		case 'coffee':
			return of('sofa').flatMap((sofa) => {
				const front = opposite(sofa.side);
				const size = sizeAt(piece, turnFor(piece, front));
				return [at(piece, beside(sofa.box, front, size, MEASURES.coffeeTable), front, 4)];
			});
		case 'armchair': {
			const [sofa] = of('sofa');
			if (!sofa) return [];
			const front = opposite(sofa.side);
			const [table] = of('coffee');
			const near = table?.box ?? outside(sofa.box, front, 90);
			const size = (to: Quarter) => sizeAt(piece, turnFor(piece, to));
			const ends = [(front + 1) % 4, (front + 3) % 4] as Quarter[];
			return [
				...ends.map((to) => at(piece, beside(near, to, size(to), MEASURES.coffeeTable), to, 4)),
				...[-45, 0, 45].map((aside) =>
					at(piece, beside(near, front, size(front), MEASURES.coffeeTable, aside), front, 3.6)
				)
			];
		}
		case 'chair': {
			return [...of('table'), ...of('desk')].flatMap((table) => {
				const own = isOwn(piece, table.piece);
				const used = (side: Quarter) =>
					of('chair').filter((one) => one.side === side && nextTo(one.box, table.box)).length;
				return seats(table, piece).map((seat) => ({
					...seat,
					points: seat.points + (own ? 0.8 : 0) - 0.3 * used(seat.side)
				}));
			});
		}
		case 'lamp':
		case 'loose':
			return of('sofa', 'armchair', 'bed', 'desk').flatMap((other) =>
				([1, 3] as const).map((step) => {
					const side = ((other.side + step) % 4) as Quarter;
					const size = sizeAt(piece, turnFor(piece, other.side));
					const box = beside(other.box, side, size, APART);
					const back = along(other.box, side)[other.side === 0 || other.side === 3 ? 0 : 1];
					const thick = isAcross(side) ? size[1] : size[0];
					const from = other.side === 0 || other.side === 3 ? back : back - thick;
					Object.assign(
						box,
						isAcross(side) ? { y1: from, y2: from + thick } : { x1: from, x2: from + thick }
					);
					return at(piece, box, other.side, 3.2, other.backed);
				})
			);
		case 'rug':
			return [
				...of('coffee').map(({ box }) => ({ box, points: 3 })),
				...of('sofa').map(({ box, side }) => ({
					box: outside(box, opposite(side), 90),
					points: 2.6
				})),
				...of('table', 'bed').map(({ box }) => ({ box, points: 2 }))
			].flatMap(({ box, points }) =>
				([0, 1] as const).map((turn) => {
					const [w, d] = sizeAt(piece, turn);
					const centre = middle(box);
					// Along what lies on it, and pushed in from the walls.
					const isAlong = w >= d === box.x2 - box.x1 >= box.y2 - box.y1;
					const x = Math.min(space.width - w / 2 - APART, Math.max(w / 2 + APART, centre.x));
					const y = Math.min(space.depth - d / 2 - APART, Math.max(d / 2 + APART, centre.y));
					const off = Math.hypot(x - centre.x, y - centre.y) / 100;
					return at(
						piece,
						boxOn({ x, y }, [w, d]),
						((turn + piece.back) % 4) as Quarter,
						points + (isAlong ? 0.5 : 0) - off
					);
				})
			);
		default:
			return [];
	}
}

const nextTo = (a: Box, b: Box) =>
	overlap(a, { x1: b.x1 - 2, y1: b.y1 - 2, x2: b.x2 + 2, y2: b.y2 + 2 });

/** The places worth trying for a piece, by what kind it is. */
function triedAt(piece: Piece, space: Space, stands: Stand[]): Stand[] {
	const own = byOthers(piece, space, stands);
	const spots = (() => {
		switch (piece.role) {
			case 'bed':
			case 'storage':
			case 'desk':
			case 'tv':
				return byWalls(piece, space, stands);
			case 'sofa':
				return [
					...(piece.corner ? inCorners(piece, space) : byWalls(piece, space, stands)),
					...onFloor(piece, space, -3.5)
				];
			case 'table':
				return [...onFloor(piece, space, 2), ...byWalls(piece, space, stands)];
			case 'rug':
				return [...own, ...onFloor(piece, space, 1)];
			case 'coffee':
				return [...own, ...onFloor(piece, space, 0)];
			case 'chair': {
				// Away from its table only when there is no room for it there.
				const spare = own.length > 0 ? AWAY : 0;
				return [
					...own,
					...byWalls(piece, space, stands).map((one) => ({ ...one, points: one.points - spare })),
					...onFloor(piece, space, -1 - spare)
				];
			}
			default:
				return [...own, ...byWalls(piece, space, stands), ...onFloor(piece, space, -1)];
		}
	})();
	return spots.map((stand) => ({
		...stand,
		points: stand.points + towards(stand, stands),
		needs: needsOf(stand)
	}));
}

/** What a layout loses for something that nobody would choose, so that all others go first. */
const AWAY = 5;
/** How far to the side of a TV's middle one sits, from any part of a sofa; null when it is not seen. */
function asideOf(tv: Stand, sofa: Stand): number | null {
	const seats = seatsOf(sofa);
	const at = middle(tv.box);
	const found = seats.flatMap(({ box, front }) => {
		const from = middle(box);
		const ahead = [from.y - at.y, at.x - from.x, at.y - from.y, from.x - at.x][front];
		if (tv.side !== front || ahead < 0) return [];
		const off = isAcross(front) ? Math.abs(at.y - from.y) : Math.abs(at.x - from.x);
		return off <= SEEN_CM ? [off] : [];
	});
	return found.length > 0 ? Math.min(...found) : null;
}
const SEEN_CM = 120;

/** A TV is seen from the sofa, and the armchairs belong with it. */
function towards(stand: Stand, stands: Stand[]): number {
	const sofa = stands.find((one) => one.piece.role === 'sofa');
	if (!sofa) return 0;
	if (stand.piece.role === 'tv') {
		const off = asideOf(stand, sofa);
		return off === null ? -AWAY : 3 - off / 60;
	}
	const [a, b] = [middle(stand.box), middle(sofa.box)];
	return stand.piece.role === 'armchair'
		? -Math.max(0, Math.hypot(a.x - b.x, a.y - b.y) - 200) / 100
		: 0;
}

/** Where one sits in a sofa, and which way: in a corner sofa, beside the other part. */
function seatsOf({ box, short, side }: Stand): { box: Box; front: Quarter }[] {
	const front = opposite(side);
	if (!short) return [{ box, front }];
	const long = isAcross(side)
		? short.front === 2
			? { ...box, y1: short.box.y2 }
			: { ...box, y2: short.box.y1 }
		: short.front === 1
			? { ...box, x1: short.box.x2 }
			: { ...box, x2: short.box.x1 };
	return [{ box: long, front }, short];
}

const DOUBLE_CM = 130;
function needsOf(stand: Stand): Need[] {
	const { piece, box, short, side } = stand;
	const front = opposite(side);
	const [left, right] = [((side + 1) % 4) as Quarter, ((side + 3) % 4) as Quarter];
	const need = (to: Quarter, far: number, worth: number, ...but: Role[]) => ({
		box: outside(box, to, far),
		worth,
		but: ['rug', ...but] as Role[]
	});
	switch (piece.role) {
		case 'bed': {
			const isDouble = piece.width_cm >= DOUBLE_CM;
			return [
				need(left, MEASURES.besideBed, isDouble ? 2.5 : 1.2, 'nightstand', 'lamp'),
				need(right, MEASURES.besideBed, isDouble ? 2.5 : 1.2, 'nightstand', 'lamp'),
				need(front, MEASURES.endOfBed, 1.5)
			];
		}
		case 'sofa':
			return seatsOf(stand).map(({ box, front }) => ({
				...need(front, MEASURES.sofaFront, short ? 1.5 : 2.5, 'coffee'),
				box: outside(box, front, MEASURES.sofaFront),
				vital: true
			}));
		case 'armchair':
			return [need(front, MEASURES.sofaFront, 1.2, 'coffee')];
		case 'desk':
			return [{ ...need(front, MEASURES.deskFront, 2.5, 'chair'), vital: true }];
		case 'storage':
			return [need(front, MEASURES.shelfFront, 2.5)];
		case 'tv':
			return [need(front, MEASURES.sofaFront, 1.5)];
		case 'table': {
			const [w, d] = [box.x2 - box.x1, box.y2 - box.y1];
			return ([0, 1, 2, 3] as const).map((to) =>
				need(to, MEASURES.tableSide, (isAcross(to) ? d : w) >= Math.max(w, d) ? 1.6 : 0.6, 'chair')
			);
		}
		case 'chair': {
			const depth = isAcross(side) ? box.x2 - box.x1 : box.y2 - box.y1;
			return [need(side, Math.max(20, MEASURES.tableSide - depth), 1)];
		}
		default:
			return [];
	}
}

/** From which sides a piece must be reached, and how far out one may stand. */
function reachedFrom({ piece, side }: Stand): { sides: Quarter[]; far: number } | null {
	const all: Quarter[] = [0, 1, 2, 3];
	switch (piece.role) {
		case 'bed':
			return { sides: [((side + 1) % 4) as Quarter, ((side + 3) % 4) as Quarter], far: 45 };
		case 'sofa':
		case 'storage':
			return { sides: [opposite(side)], far: 45 };
		// Past the chair.
		case 'desk':
			return { sides: [opposite(side)], far: 110 };
		case 'table':
			return { sides: all, far: 110 };
		case 'armchair':
		case 'chair':
			return { sides: all, far: 45 };
		default:
			return null;
	}
}

const both = (a: Set<number>, b: Set<number>) => new Set([...a].filter((one) => b.has(one)));

/** Walking about in a room, on squares: where a person's middle can be. */
class Walk {
	readonly #columns: number;
	readonly #rows: number;
	/** The way in through each door and opening; all of them must meet. */
	entries: Box[];
	readonly #queue: Int32Array;

	constructor(space: Space) {
		this.#columns = Math.max(1, Math.floor(space.width / CELL));
		this.#rows = Math.max(1, Math.floor(space.depth / CELL));
		this.#queue = new Int32Array(this.#columns * this.#rows);
		this.entries = [...space.doors.map(({ box }) => box), ...space.openings];
	}

	/** Half the way's width, less half a square, as the middle seldom falls right on one. */
	static readonly #half = MEASURES.walk / 2 - CELL / 2;

	empty(space: Space): Uint8Array {
		const grid = new Uint8Array(this.#columns * this.#rows);
		const far = 1e4;
		// Never so wide that nobody could be in a narrow hall.
		const wall = Math.min(Walk.#half, Math.min(space.width, space.depth) / 2 - CELL);
		const { width, depth } = space;
		for (const box of [
			{ x1: -far, x2: far, y1: -far, y2: wall - Walk.#half },
			{ x1: -far, x2: far, y1: depth - wall + Walk.#half, y2: far },
			{ x1: -far, x2: wall - Walk.#half, y1: -far, y2: far },
			{ x1: width - wall + Walk.#half, x2: far, y1: -far, y2: far },
			...space.taken
		])
			this.fill(grid, box);
		return grid;
	}

	#cells(box: Box, grow: number): [number, number, number, number] {
		// The squares whose middles are inside the box.
		return [
			Math.max(0, Math.ceil((box.x1 - grow) / CELL - 0.5 + EPS)),
			Math.min(this.#columns - 1, Math.floor((box.x2 + grow) / CELL - 0.5 - EPS)),
			Math.max(0, Math.ceil((box.y1 - grow) / CELL - 0.5 + EPS)),
			Math.min(this.#rows - 1, Math.floor((box.y2 + grow) / CELL - 0.5 - EPS))
		];
	}

	fill(grid: Uint8Array, box: Box) {
		const [x1, x2, y1, y2] = this.#cells(box, Walk.#half);
		for (let y = y1; y <= y2; y++) {
			for (let x = x1; x <= x2; x++) grid[y * this.#columns + x] = 1;
		}
	}

	/** Marks the floor that hangs together with 2, 3 and so on, and says how large each part is. */
	#parts(grid: Uint8Array): { marks: Uint8Array; sizes: number[] } {
		const marks = grid.slice();
		const sizes: number[] = [];
		const queue = this.#queue;
		for (let start = 0; start < marks.length; start++) {
			if (marks[start] !== 0 || sizes.length > 200) continue;
			const mark = sizes.length + 2;
			let [head, tail] = [0, 0];
			queue[tail++] = start;
			marks[start] = mark;
			while (head < tail) {
				const cell = queue[head++];
				const x = cell % this.#columns;
				const next = [
					x > 0 ? cell - 1 : -1,
					x < this.#columns - 1 ? cell + 1 : -1,
					cell - this.#columns,
					cell + this.#columns
				];
				for (const to of next) {
					if (to < 0 || to >= marks.length || marks[to] !== 0) continue;
					marks[to] = mark;
					queue[tail++] = to;
				}
			}
			sizes.push(tail);
		}
		return { marks, sizes };
	}

	#touched(marks: Uint8Array, box: Box): Set<number> {
		const found = new Set<number>();
		const [x1, x2, y1, y2] = this.#cells(box, 0);
		for (let y = y1; y <= y2; y++) {
			for (let x = x1; x <= x2; x++) {
				const mark = marks[y * this.#columns + x];
				if (mark > 1) found.add(mark);
			}
		}
		return found;
	}

	/** The part of the floor that all ways in and all pieces share, as a share of the room; null without one. */
	free(grid: Uint8Array, stands: Stand[]): number | null {
		const { marks, sizes } = this.#parts(grid);
		let common = new Set(sizes.map((_, i) => i + 2));
		for (const entry of this.entries) common = both(common, this.#touched(marks, entry));
		for (const stand of stands) {
			const from = reachedFrom(stand);
			if (!from) continue;
			const touched = new Set<number>();
			const floors = from.sides.map((side) => outside(stand.box, side, from.far));
			// A corner sofa is also reached past the end of its short part.
			if (stand.short) floors.push(outside(stand.short.box, opposite(stand.side), from.far));
			for (const floor of floors) {
				for (const mark of this.#touched(marks, floor)) touched.add(mark);
			}
			common = both(common, touched);
		}
		if (common.size === 0) return null;
		return Math.max(...[...common].map((mark) => sizes[mark - 2])) / marks.length;
	}
}

/** What a piece loses, and makes the others lose, by standing on floor that is needed. */
function lost(stand: Stand, stands: Stand[], space: Space): number {
	const { role } = stand.piece;
	let points = 0;
	const room: Box = { x1: 0, y1: 0, x2: space.width, y2: space.depth };
	const price = (worth: number, share: number, vital?: boolean) =>
		worth * Math.min(1, share) + (vital && share > CROWDED ? AWAY : 0);
	for (const { box, worth, but, vital } of stand.needs) {
		const size = areaOf(box);
		let covered = size - shared(box, room);
		for (const taken of space.taken) covered += shared(box, taken);
		for (const { box: fixed } of space.fixed) covered += shared(box, fixed);
		for (const other of stands) {
			if (!but.includes(other.piece.role)) covered += covering(other, box);
		}
		points += price(worth, covered / size, vital);
	}
	if (role === 'rug') return points;
	for (const other of stands) {
		for (const { box, worth, but, vital } of other.needs) {
			if (!but.includes(role)) points += price(worth, covering(stand, box) / areaOf(box), vital);
		}
	}
	for (const front of space.fronts) points += (3 * covering(stand, front)) / areaOf(front);
	for (const open of space.openings) points += (3 * covering(stand, open)) / areaOf(open);
	return points;
}

/** Which way of standing a piece has: by which wall, or in which part of the floor. */
const regionOf = ({ backed, side, box }: Stand, { width, depth }: Space) => {
	if (backed) return side;
	const { x, y } = middle(box);
	return 4 + (x < width / 2 ? 0 : 1) + (y < depth / 2 ? 0 : 2);
};

/** The parts of a room that `regionOf` tells apart. */
const WALLS = [0, 1, 2, 3];
const FLOOR = [4, 5, 6, 7];

/** How often walking is tried for one piece, as that is what takes time. */
const CHECKS = 120;

type Outcome = { states: State[]; left: Piece[] };

/**
 * Puts the pieces down one after the other, and goes on with the best few arrangements each
 * time. A piece that has no room in any of them is left out and told of. `first` holds the first
 * piece to one part of the room.
 */
function* arranged(
	pieces: Piece[],
	space: Space,
	walk: Walk,
	start: Uint8Array,
	keep: number,
	first: number | null
): Generator<void, Outcome> {
	let states: State[] = [{ stands: [], points: 0, grid: start }];
	const left: Piece[] = [];
	const never = forbidden(space);
	/** Whether a chair of a desk's or table's own could stand at it, before the rest is put down. */
	const hasSeat = (table: Stand) => {
		if (table.piece.role !== 'desk' && table.piece.role !== 'table') return true;
		const chair = pieces.find((one) => one.role === 'chair' && isOwn(one, table.piece));
		return (
			!chair ||
			seats(table, chair).some(
				({ box }) =>
					inside(box, space) &&
					![...never, ...space.fixed.map(({ box }) => box)].some((other) => overlap(box, other))
			)
		);
	};
	for (const [i, piece] of pieces.entries()) {
		const isRug = piece.role === 'rug';
		const tried: { state: State; stand: Stand; points: number; parent: number }[] = [];
		for (const [parent, state] of states.entries()) {
			for (const stand of triedAt(piece, space, state.stands)) {
				if (i === 0 && first !== null && regionOf(stand, space) !== first) continue;
				if (!inside(around(partsOf(stand)), space)) continue;
				if (never.some((other) => covers(stand, other))) continue;
				if (!isRug && space.fixed.some(({ box }) => covers(stand, box))) continue;
				if (
					state.stands.some(
						(other) =>
							(other.piece.role === 'rug') === isRug &&
							partsOf(other).some((part) => covers(stand, part))
					)
				)
					continue;
				const alone = hasSeat(stand) ? 0 : AWAY;
				const points = state.points + stand.points - lost(stand, state.stands, space) - alone;
				tried.push({ state, stand, points, parent });
			}
			yield;
		}
		tried.sort((a, b) => b.points - a.points);
		const next: State[] = [];
		let checks = 0;
		// Not all from the same one, as they would then only differ in the last piece.
		const children = new Map<number, number>();
		const most = states.length === 1 ? keep : Math.max(1, Math.ceil(keep / 4));
		for (const { state, stand, points, parent } of tried) {
			if (next.length >= keep || checks >= CHECKS) break;
			if ((children.get(parent) ?? 0) >= most) continue;
			let { grid } = state;
			const stands = [...state.stands, stand];
			if (!isRug) {
				grid = grid.slice();
				for (const part of partsOf(stand)) walk.fill(grid, part);
				checks++;
				yield;
				if (walk.free(grid, stands) === null) continue;
			}
			children.set(parent, (children.get(parent) ?? 0) + 1);
			next.push({ stands, points, grid });
		}
		if (next.length > 0) states = next;
		else left.push(piece);
	}
	return { states: left.length === pieces.length ? [] : states, left };
}

/** What is good about a suggestion; each is true of it, and the first that no other has is said. */
export type Merit =
	| 'bed_sides'
	| 'sofa_tv'
	| 'desk_window'
	| 'chairs'
	| 'wide_way'
	| 'most_floor'
	| 'free_window'
	| 'backs'
	/** True of every suggestion. */
	| 'reach';

export type Suggestion = {
	/** Where each piece stands, on the drawing. */
	places: Record<string, Place>;
	/** Where the piece that matters most stands. */
	main: Standing;
	/** What tells it from another suggestion whose main piece stands by the same wall. */
	apart?: { spot: Spot } | Standing;
	/** Where the rest stands, for those who do not see the drawing. */
	rest: Standing[];
	/** None is said when the app cannot know. */
	merit: Merit | null;
	/** What is not so good about it, the worst first. */
	flaws: Flaw[];
};
/**
 * A piece by a wall, which is told by the room's window when only one wall has any, in a corner
 * (the sides are then its two walls, up or down first), or out on the floor.
 */
export type Standing = {
	name: string;
	at:
		| { wall: Side; by: 'window' | 'opposite' | null }
		| { corner: ['up' | 'down', 'left' | 'right'] }
		| null;
};
/** The first three are what nobody would choose, and are shown only when there is nothing else. */
export type Flaw = {
	kind: 'chair' | 'tv' | 'sofa_front' | 'nightstand' | 'bed_side' | 'shelf_front' | 'bed_window';
	name: string;
};
const SERIOUS: Flaw['kind'][] = ['chair', 'tv', 'sofa_front'];
/** Where along its wall a piece stands, beside where the other suggestions have it. */
export type Spot = Side | 'middle';

export type Furnished =
	| { suggestions: Suggestion[] }
	/** Pieces that the rest would have room without. */
	| { blocked: { id: string; name: string }[] };

const sameName = ({ id, name }: { id: string; name: string }) => ({ id, name });

/**
 * Two or three ways to place the pieces, best first, or which pieces are in the way. A generator,
 * so that the page can do other things between its steps.
 */
export function* furnish(
	chosen: PieceIn[],
	space: Space,
	toPlace: (stand: { box: Point; turn: number }) => Place
): Generator<void, Furnished> {
	const known = chosen.map(prepared);
	// Beside a sofa a TV has its wall before what can stand anywhere.
	const hasSofa = known.some(({ role }) => role === 'sofa');
	const turnOf = ({ role }: Piece) =>
		role === 'tv' && hasSofa ? ORDER.indexOf('sofa') + 0.5 : ORDER.indexOf(role);
	const pieces = known.sort(
		(a, b) => turnOf(a) - turnOf(b) || b.area - a.area || (a.id < b.id ? -1 : 1)
	);
	if (pieces.length === 0) return { suggestions: [] };

	const walk = new Walk(space);
	const bare = walk.empty(space);
	// A way in that is too narrow in an empty room says something about the drawing only.
	walk.entries = walk.entries.filter((entry) => {
		const alone = new Walk(space);
		alone.entries = [entry];
		return alone.free(bare, []) !== null;
	});
	if (walk.free(bare, []) === null) walk.entries = [];
	const start = (fixed: Space['fixed']) => {
		const grid = bare.slice();
		for (const { box } of fixed) walk.fill(grid, box);
		return grid;
	};
	const grid = start(space.fixed);

	const keep = Math.max(3, Math.min(14, Math.floor(110 / pieces.length)));
	const isBlocked = walk.free(grid, []) === null;
	if (!isBlocked) {
		const { role } = pieces[0];
		const isWalled = ['bed', 'sofa', 'desk', 'storage', 'tv'].includes(role);
		// A sofa stands out on the floor only when no wall has room for it.
		const rounds = isWalled
			? [WALLS, ...(role === 'sofa' ? [FLOOR] : [])]
			: role === 'table'
				? [[...WALLS, ...FLOOR]]
				: [[null]];
		const whole: Outcome[] = [];
		for (const regions of rounds) {
			if (whole.length > 0) break;
			for (const region of regions) {
				const outcome = yield* arranged(pieces, space, walk, grid, keep, region);
				if (outcome.states.length > 0 && outcome.left.length === 0) whole.push(outcome);
			}
		}
		if (whole.length > 0) {
			const states = whole.flatMap(({ states }) => states);
			const picked = pick(states, space, walk);
			return { suggestions: described(picked, space, walk, toPlace) };
		}
	}

	// Something that stays may be what is in the way.
	for (const [i, one] of space.fixed.entries()) {
		if (i >= 6) break;
		const fixed = space.fixed.filter((other) => other !== one);
		if (walk.free(start(fixed), []) === null) continue;
		const without = { ...space, fixed };
		const { left } = yield* arranged(pieces, without, walk, start(fixed), 4, null);
		if (left.length === 0) return { blocked: [sameName(one)] };
	}
	if (isBlocked) return { blocked: space.fixed.map(sameName) };

	const { left } = yield* arranged(pieces, space, walk, grid, keep, null);
	if (left.length <= 1) return { blocked: (left.length ? left : [pieces[0]]).map(sameName) };
	// Rather one large piece than several small ones.
	for (const one of pieces.toSorted((a, b) => b.area - a.area).slice(0, 6)) {
		const rest = pieces.filter((piece) => piece !== one);
		const outcome = yield* arranged(rest, space, walk, grid, 4, null);
		if (outcome.left.length === 0) return { blocked: [sameName(one)] };
	}
	return { blocked: left.map(sameName) };
}

/** A suggestion this many points below the best is not worth showing. */
const POOR = 5;
const FAR_CM = 100;

/** How much of the floor that a piece needs something stands on. */
const crowding = ({ box, but }: Need, stand: Stand, stands: Stand[], space: Space) =>
	([...space.taken, ...space.fixed.map(({ box }) => box)].reduce(
		(sum, other) => sum + shared(box, other),
		0
	) +
		stands
			.filter((other) => other !== stand && !but.includes(other.piece.role))
			.reduce((sum, other) => sum + covering(other, box), 0) +
		areaOf(box) -
		shared(box, { x1: 0, y1: 0, x2: space.width, y2: space.depth })) /
	areaOf(box);

function flawsOf({ stands }: State, space: Space): Flaw[] {
	const of = (role: Role) => stands.filter(({ piece }) => piece.role === role);
	const found: Flaw[] = [];
	const add = (kind: Flaw['kind'], { piece }: Stand) => found.push({ kind, name: piece.name });
	const tables = [...of('desk'), ...of('table')];
	for (const chair of of('chair')) {
		const own = tables.filter(({ piece }) => isOwn(chair.piece, piece));
		if (own.length > 0 && !own.some(({ box }) => nextTo(chair.box, box))) add('chair', chair);
	}
	const [sofa] = of('sofa');
	if (sofa) for (const tv of of('tv')) if (asideOf(tv, sofa) === null) add('tv', tv);
	const crowded = (stand: Stand) =>
		stand.needs.some((need) => crowding(need, stand, stands, space) > CROWDED);
	for (const one of of('sofa')) if (crowded(one)) add('sofa_front', one);
	const beds = of('bed');
	for (const stand of beds.length > 0 ? of('nightstand') : []) {
		if (!beds.some(({ box }) => nextTo(stand.box, box))) add('nightstand', stand);
	}
	for (const bed of beds) {
		const free = bed.needs.slice(0, 2).filter((need) => crowding(need, bed, stands, space) < 0.3);
		if (bed.piece.width_cm >= DOUBLE_CM && free.length < 2) add('bed_side', bed);
	}
	for (const shelf of of('storage')) if (crowded(shelf)) add('shelf_front', shelf);
	for (const bed of beds) if (isByWindow(bed, space)) add('bed_window', bed);
	return found;
}

const isByWindow = ({ side, box, backed }: Stand, space: Space) =>
	backed && behind(space, side, ...along(box, side)).window > 0.3;

/** The best arrangements that really differ. */
function pick(states: State[], space: Space, walk: Walk): State[] {
	const serious = states.map(
		(state) => flawsOf(state, space).filter(({ kind }) => SERIOUS.includes(kind)).length
	);
	const fewest = Math.min(...serious);
	const rated = states
		.filter((_, i) => serious[i] === fewest)
		.map((state) => ({
			state,
			points: state.points + 3 * (walk.free(state.grid, state.stands) ?? 0)
		}))
		.sort((a, b) => b.points - a.points);
	const picked: State[] = [];
	const key = (state: State, i: number) =>
		state.stands[i] ? regionOf(state.stands[i], space) : null;
	const moved = (a: State, b: State) => {
		const [p, q] = [middle(a.stands[0].box), middle(b.stands[0].box)];
		return Math.hypot(p.x - q.x, p.y - q.y) >= FAR_CM;
	};
	const isLarge = (state: State) => (state.stands[1]?.piece.area ?? 0) >= 4000;
	const differs = [
		// The first piece by another wall, and otherwise somewhere else, or the second one so.
		(a: State, b: State) => key(a, 0) !== key(b, 0) && moved(a, b),
		(a: State, b: State) => moved(a, b) || (isLarge(a) && key(a, 1) !== key(b, 1))
	];
	for (const differ of differs) {
		for (const { state, points } of rated) {
			if (picked.length >= 3 || points < rated[0].points - POOR) break;
			if (picked.every((other) => differ(state, other))) picked.push(state);
		}
	}
	return picked;
}

function meritsOf({ stands, grid }: State, space: Space, walk: Walk): Set<Merit> {
	const found = new Set<Merit>();
	const of = (role: Role) => stands.filter(({ piece }) => piece.role === role);
	/** Nearly all of the floor that a piece needs is free. */
	const isFree = (stand: Stand, need = stand.needs) =>
		lost(
			{ ...stand, needs: need, piece: { ...stand.piece, role: 'rug' } },
			stands.filter((one) => one !== stand),
			space
		) <
		0.08 *
			Math.max(
				EPS,
				need.reduce((sum, { worth }) => sum + worth, 0)
			);
	const beds = of('bed');
	if (beds.length > 0 && beds.every((bed) => isFree(bed, bed.needs.slice(0, 2)))) {
		found.add('bed_sides');
	}
	const [sofa] = of('sofa');
	if (sofa && of('tv').some((tv) => (asideOf(tv, sofa) ?? 60) < 60)) found.add('sofa_tv');
	if (of('desk').some((desk) => isByWindow(desk, space))) found.add('desk_window');
	const chairs = of('chair');
	if (
		chairs.length > 1 &&
		chairs.every((chair) => isFree(chair) && of('table').some(({ box }) => nextTo(chair.box, box)))
	) {
		found.add('chairs');
	}
	const standing = stands.filter(({ piece }) => piece.role !== 'rug').flatMap(partsOf);
	if (walk.entries.length > 1 && !space.unknown) {
		// As wide as the standard wants it, 90 cm.
		const wide = grid.slice();
		for (const box of standing) {
			walk.fill(wide, { x1: box.x1 - 10, y1: box.y1 - 10, x2: box.x2 + 10, y2: box.y2 + 10 });
		}
		if (walk.free(wide, []) !== null) found.add('wide_way');
	}
	const windows = space.walls.filter(({ window }) => window);
	const isBefore = ({ side, from, to }: Space['walls'][number], box: Box) =>
		overlap(
			box,
			isAcross(side)
				? {
						y1: from,
						y2: to,
						x1: side === 1 ? space.width - 60 : 0,
						x2: side === 1 ? space.width : 60
					}
				: {
						x1: from,
						x2: to,
						y1: side === 2 ? space.depth - 60 : 0,
						y2: side === 2 ? space.depth : 60
					}
		);
	const all = [...standing, ...space.fixed.map(({ box }) => box)];
	if (windows.length > 0 && !windows.some((one) => all.some((box) => isBefore(one, box)))) {
		found.add('free_window');
	}
	const walled = stands.filter(({ piece }) =>
		['bed', 'sofa', 'storage', 'desk'].includes(piece.role)
	);
	if (walled.length > 0 && walled.every(({ backed }) => backed)) found.add('backs');
	if (!space.unknown) found.add('reach');
	return found;
}

const MERITS: Merit[] = [
	'bed_sides',
	'sofa_tv',
	'desk_window',
	'chairs',
	'wide_way',
	'free_window',
	'backs',
	'reach'
];

function stoodBy({ piece, backed, side, box, short }: Stand, space: Space): Standing {
	const { name } = piece;
	if (!backed) return { name, at: null };
	if (short) {
		const { x, y } = middle(around([box, short.box]));
		return {
			name,
			at: { corner: [y < space.depth / 2 ? 'up' : 'down', x < space.width / 2 ? 'left' : 'right'] }
		};
	}
	const lit = new Set(space.walls.filter(({ window }) => window).map(({ side }) => side));
	const [only] = lit.size === 1 ? lit : [];
	const by =
		only === undefined
			? null
			: only === side && behind(space, side, ...along(box, side)).window > 0.3
				? 'window'
				: opposite(only) === side
					? 'opposite'
					: null;
	return { name, at: { wall: SIDES[side], by } };
}

/** Suggestions with the same words for the main piece are told apart by where along the wall it is. */
function apart(states: State[], i: number, space: Space): Suggestion['apart'] {
	const words = ({ stands: [main] }: State) => JSON.stringify(stoodBy(main, space));
	const alike = states.filter((state) => words(state) === words(states[i]));
	if (alike.length < 2) return undefined;
	const at = alike.map(({ stands }) => middle(stands[0].box));
	const mine = at[alike.indexOf(states[i])];
	const spread = (axis: 'x' | 'y') =>
		Math.max(...at.map((one) => one[axis])) - Math.min(...at.map((one) => one[axis]));
	const axis = spread('x') >= spread('y') ? 'x' : 'y';
	if (spread(axis) >= FAR_CM) {
		const [low, high] = axis === 'x' ? (['left', 'right'] as const) : (['up', 'down'] as const);
		const share = (mine[axis] - Math.min(...at.map((one) => one[axis]))) / spread(axis);
		return { spot: share < 0.34 ? low : share > 0.66 ? high : 'middle' };
	}
	const second = states[i].stands[1];
	return second && stoodBy(second, space);
}

function described(
	states: State[],
	space: Space,
	walk: Walk,
	toPlace: (stand: { box: Point; turn: number }) => Place
): Suggestion[] {
	const merits = states.map((state) => meritsOf(state, space, walk));
	const floors = states.map((state) => walk.free(state.grid, state.stands) ?? 0);
	const widest = floors.indexOf(Math.max(...floors));
	const said = new Set<Merit>();
	return states.map((state, i) => {
		const own = MERITS.filter((merit) => merits[i].has(merit));
		const others = merits.filter((_, j) => j !== i);
		const merit =
			own.find((one) => !others.some((other) => other.has(one))) ??
			(i === widest && states.length > 1 && !space.unknown ? 'most_floor' : null) ??
			own.find((one) => !said.has(one)) ??
			own[0] ??
			null;
		if (merit) said.add(merit);
		return {
			places: Object.fromEntries(
				state.stands.map((stand) => [
					stand.piece.id,
					toPlace({ box: middle(around(partsOf(stand))), turn: stand.turn * 90 })
				])
			),
			main: stoodBy(state.stands[0], space),
			apart: apart(states, i, space),
			rest: state.stands.slice(1).map((stand) => stoodBy(stand, space)),
			merit,
			flaws: flawsOf(state, space)
		};
	});
}

/** A room and the pieces in it, as the page knows them. */
export type RoomIn = {
	home: HomeModel;
	rooms: Room[];
	/** Which of the rooms. */
	room: number;
	drawingCm: number;
	ratio: number;
	/** The kitchen's worktops, when they are known. */
	units?: Flat[];
	/** Every piece that stands on the drawing and stays there. */
	staying: { piece: PieceIn; place: Place }[];
	/** The room has fixtures that the app does not know the place of. */
	unknown?: boolean;
};

const NEAR_M = 0.021;

/** The room in cm: its walls, doors and what stands in it already. */
export function spaceOf({
	home,
	rooms,
	room,
	drawingCm,
	ratio,
	units = [],
	staying,
	unknown = false
}: RoomIn): Space {
	const floor = home.floors[room];
	const [width, depth] = [(floor.x2 - floor.x1) * 100, (floor.z2 - floor.z1) * 100];
	const whole: Box = { x1: 0, y1: 0, x2: width, y2: depth };
	const inCm = (box: Flat): Box => ({
		x1: (box.x1 - floor.x1) * 100,
		x2: (box.x2 - floor.x1) * 100,
		y1: (box.z1 - floor.z1) * 100,
		y2: (box.z2 - floor.z1) * 100
	});
	const clipped = (box: Box): Box => ({
		x1: Math.max(0, box.x1),
		y1: Math.max(0, box.y1),
		x2: Math.min(width, box.x2),
		y2: Math.min(depth, box.y2)
	});
	const isHere = (box: Box) => box.x2 - box.x1 > 2 && box.y2 - box.y1 > 2;

	/** Where something outside the room touches it: the side, and from where to where along it. */
	function touching(box: Flat): { side: Quarter; from: number; to: number } | null {
		const cm = inCm(box);
		const near = (a: number, b: number) => Math.abs(a - b) <= NEAR_M;
		const [side] = (
			[
				[0, near(box.z2, floor.z1)],
				[1, near(box.x1, floor.x2)],
				[2, near(box.z1, floor.z2)],
				[3, near(box.x2, floor.x1)]
			] as const
		).flatMap(([side, touches]) => (touches ? [side] : []));
		if (side === undefined) return null;
		const [from, to] = isAcross(side)
			? [Math.max(0, cm.y1), Math.min(depth, cm.y2)]
			: [Math.max(0, cm.x1), Math.min(width, cm.x2)];
		return to - from > 30 ? { side, from, to } : null;
	}
	/** The floor inside the room along a part of its side. */
	const strip = (side: Quarter, from: number, to: number, deep: number): Box => {
		const edge: Box = isAcross(side)
			? { x1: side === 3 ? 0 : width, x2: side === 3 ? 0 : width, y1: from, y2: to }
			: { x1: from, x2: to, y1: side === 0 ? 0 : depth, y2: side === 0 ? 0 : depth };
		return clipped(outside(edge, opposite(side), deep));
	};

	const walls = wallFaces(home).flatMap(({ room: of, across, at, from, to, into, part }) => {
		if (of !== room || (part !== 'whole' && part !== 'sill')) return [];
		const side: Quarter = across === 'x' ? (into > 0 ? 3 : 1) : into > 0 ? 0 : 2;
		const edge = [floor.z1, floor.x2, floor.z2, floor.x1][side];
		if (Math.abs(at - edge) > 1e-3) return [];
		const zero = across === 'x' ? floor.z1 : floor.x1;
		return [{ side, from: (from - zero) * 100, to: (to - zero) * 100, window: part === 'sill' }];
	});
	const doors = home.doors.flatMap((door) => {
		const edge = touching(door);
		return edge
			? [{ side: edge.side, box: strip(edge.side, edge.from, edge.to, MEASURES.doorDepth) }]
			: [];
	});
	const isCloset = (box: Flat) =>
		home.wardrobes.some((row) => shared(inCm(row), inCm(box)) > areaOf(inCm(box)) / 2);
	const openings = [...home.floors.filter((_, i) => i !== room), ...home.extras]
		.filter((area) => !isCloset(area))
		.flatMap((area) => {
			const edge = touching(area);
			return edge ? [strip(edge.side, edge.from, edge.to, 60)] : [];
		});
	const fronts = home.wardrobes
		.filter((row) => row.room === room)
		.map(({ front, ...row }) => {
			const side = ({ z1: 0, x2: 1, z2: 2, x1: 3 } as const)[front];
			return clipped(outside(inCm(row), side, MEASURES.shelfFront));
		});
	const worktops = units.map(inCm).map(clipped).filter(isHere);
	const before = worktops.map((unit) => {
		// Its long side away from the wall.
		const isUpright = unit.y2 - unit.y1 > unit.x2 - unit.x1;
		const { x, y } = middle(unit);
		const side: Quarter = isUpright ? (x < width / 2 ? 1 : 3) : y < depth / 2 ? 2 : 0;
		return clipped(outside(unit, side, MEASURES.tableSide));
	});
	const taken = [
		...home.wardrobes.map(inCm),
		// A room that is drawn inside this one.
		...home.floors.filter((other, i) => i !== room && areaOf(inCm(other)) < width * depth).map(inCm)
	]
		.map(clipped)
		.filter(isHere);

	const fixed = staying.flatMap(({ piece, place }) => {
		if (shapeOf(piece.name)[0] === 'rug') return [];
		const half = reach(piece, place.turn, drawingCm, ratio);
		const metres = (x: number, y: number) => ({
			x: (x * drawingCm) / 100,
			z: (y * drawingCm) / 100 / ratio
		});
		const [a, b] = [
			metres(place.x - half.x, place.y - half.y),
			metres(place.x + half.x, place.y + half.y)
		];
		const box = clipped(inCm({ x1: a.x, x2: b.x, z1: a.z, z2: b.z }));
		// One in the next room whose edge is drawn over the wall is not in this one.
		const least = roomAt(place, rooms) === rooms[room] ? 0 : 15;
		return isHere(box) && Math.min(box.x2 - box.x1, box.y2 - box.y1) > least
			? [{ id: piece.id, name: piece.name, box }]
			: [];
	});
	return {
		width: whole.x2,
		depth: whole.y2,
		walls,
		doors,
		openings,
		taken: [...taken, ...worktops],
		fronts: [...fronts, ...before].filter((box) => areaOf(box) > 100),
		fixed,
		unknown
	};
}

/** From the middle of a piece in the room, in cm, to its place on the drawing. */
export function onPlan({
	home,
	room,
	drawingCm,
	ratio
}: Pick<RoomIn, 'home' | 'room' | 'drawingCm' | 'ratio'>) {
	const floor = home.floors[room];
	return ({ box, turn }: { box: Point; turn: number }): Place => ({
		...byDrawing({
			x: (floor.x1 * 100 + box.x) / drawingCm,
			y: ((floor.z1 * 100 + box.y) / drawingCm) * ratio
		}),
		turn
	});
}

const SLICE_MS = 12;
/** Runs a generator in short turns, so that taps and scrolling come between; null when stopped. */
export async function inTurns<T>(
	steps: Generator<void, T>,
	stopped: () => boolean,
	rest = () => new Promise<void>((done) => setTimeout(done))
): Promise<T | null> {
	for (;;) {
		const until = performance.now() + SLICE_MS;
		do {
			const { done, value } = steps.next();
			if (done) return value;
		} while (performance.now() < until);
		await rest();
		if (stopped()) return null;
	}
}
