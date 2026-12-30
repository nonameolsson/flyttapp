// Clears away the furniture that is already drawn on a floor plan (spec 7.21),
// so that the household's own is not drawn on top of it. Each piece is a box on the
// drawing, covered with the colour of the floor around it. Pure: src/routes/(app)/
// listings/[id]/furniture/ClearedPlan.svelte reads and shows the pixels.
import { MIN_ROOM, movedRoom, newRoom, roomAt, type Room } from '#lib/furniture.ts';

export type Pixels = { width: number; height: number; data: Uint8ClampedArray };
/** A box in whole pixels; x2 and y2 are just outside it. */
type Edges = { x1: number; y1: number; x2: number; y2: number };

/** So far outside a box its piece may still reach, as a share of the drawing's longest side. */
const SLACK = 0.009;
/** How far around a box the floor's colour is looked for. */
const RING = 0.005;
/**
 * A difference in colour that is a line, not the unevenness of a photo or a scan. Tried again with
 * a larger one, as a piece on a wooden floor is otherwise one with the grain of the boards.
 */
const INK = [24, 70];
/** Darker than this (all three colours together) is a wall, not a floor. */
const WALL = 200;

/**
 * The box without what lies in a wall: a piece stands in its room, but the box may
 * reach a little too far. A box that is mostly outside is left alone, as the room is then wrong.
 */
export function withinRoom<Box extends Omit<Room, 'name'>>(box: Box, rooms: Room[]): Box {
	const room = roomAt({ x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 }, rooms);
	if (!room) return box;
	const inside = {
		...box,
		x1: Math.max(box.x1, room.x1),
		y1: Math.max(box.y1, room.y1),
		x2: Math.min(box.x2, room.x2),
		y2: Math.min(box.y2, room.y2)
	};
	const area = ({ x1, y1, x2, y2 }: Omit<Room, 'name'>) => (x2 - x1) * (y2 - y1);
	return area(inside) > area(box) / 2 ? inside : box;
}

/** A box for a member to put on a piece: small, in the largest room when the rooms are known. */
export function newDrawn(name: string, drawn: Room[], rooms: Room[]): Room {
	const size = ({ x1, y1, x2, y2 }: Room) => (x2 - x1) * (y2 - y1);
	const room = rooms.reduce<Room | null>((a, b) => (a && size(a) >= size(b) ? a : b), null);
	if (!room) return newRoom(name, drawn);
	const [w, h] = [(room.x2 - room.x1) * 0.3, (room.y2 - room.y1) * 0.3];
	const step = 0.1 + (drawn.length % 5) * 0.12;
	const at = { x: room.x1 + (room.x2 - room.x1) * step, y: room.y1 + (room.y2 - room.y1) * step };
	return movedRoom(
		{
			name,
			x1: 0,
			y1: 0,
			x2: Math.max(w, MIN_ROOM * 2),
			y2: Math.max(h, MIN_ROOM * 2)
		},
		at
	);
}

/** The most common colour just outside the box, which is the floor's; white when there is only wall. */
function floorColour({ width, data }: Pixels, box: Edges, ring: Edges): [number, number, number] {
	const groups = new Map<number, number[]>();
	for (let y = ring.y1; y < ring.y2; y++) {
		for (let x = ring.x1; x < ring.x2; x++) {
			if (y >= box.y1 && y < box.y2 && x >= box.x1 && x < box.x2) {
				x = box.x2 - 1;
				continue;
			}
			const at = (y * width + x) * 4;
			const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
			if (r + g + b <= WALL) continue;
			const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
			const group = groups.get(key);
			if (group) {
				group[0] += 1;
				group[1] += r;
				group[2] += g;
				group[3] += b;
			} else groups.set(key, [1, r, g, b]);
		}
	}
	let most = [0, 0, 0, 0];
	for (const group of groups.values()) if (group[0] > most[0]) most = group;
	const [count, r, g, b] = most;
	return count === 0
		? [255, 255, 255]
		: [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

/**
 * What to lay over the drawing: clear, except where a piece was. `drawn` and
 * `rooms` are shares of the drawing.
 */
export function coverDrawn(picture: Pixels, drawn: Room[], rooms: Room[]): Uint8ClampedArray {
	const { width, height, data } = picture;
	const cover = new Uint8ClampedArray(width * height * 4);
	const longest = Math.max(width, height);
	const slack = Math.max(2, Math.round(longest * SLACK));
	const ring = Math.max(2, Math.round(longest * RING));
	const edges = (box: Omit<Room, 'name'>): Edges => ({
		x1: Math.max(0, Math.round(box.x1 * width)),
		y1: Math.max(0, Math.round(box.y1 * height)),
		x2: Math.min(width, Math.round(box.x2 * width)),
		y2: Math.min(height, Math.round(box.y2 * height))
	});
	const whole: Edges = { x1: 0, y1: 0, x2: width, y2: height };
	const wider = (box: Edges, by: number, limit: Edges): Edges => ({
		x1: Math.min(box.x1, Math.max(limit.x1, box.x1 - by)),
		y1: Math.min(box.y1, Math.max(limit.y1, box.y1 - by)),
		x2: Math.max(box.x2, Math.min(limit.x2, box.x2 + by)),
		y2: Math.max(box.y2, Math.min(limit.y2, box.y2 + by))
	});

	for (const piece of drawn) {
		const box = edges(withinRoom(piece, rooms));
		if (box.x2 <= box.x1 || box.y2 <= box.y1) continue;
		const room = roomAt({ x: (piece.x1 + piece.x2) / 2, y: (piece.y1 + piece.y2) / 2 }, rooms);
		const limit = room ? edges(room) : whole;
		const [r, g, b] = floorColour(picture, box, wider(box, ring, limit));
		const paint = (at: number) => {
			cover[at * 4] = r;
			cover[at * 4 + 1] = g;
			cover[at * 4 + 2] = b;
			cover[at * 4 + 3] = 255;
		};
		for (let y = box.y1; y < box.y2; y++)
			for (let x = box.x1; x < box.x2; x++) paint(y * width + x);

		// What of the piece sticks out of its box: lines that begin at the box or run along
		// it, and end nearby. Walls and floor boards go on, and a room's name is not by the edge.
		const near = wider(box, slack, limit);
		const [w, h] = [near.x2 - near.x1, near.y2 - near.y1];
		const inBox = (x: number, y: number) => x >= box.x1 && x < box.x2 && y >= box.y1 && y < box.y2;
		for (const ink of INK) {
			const seen = new Uint8Array(w * h);
			const isInk = (x: number, y: number) => {
				const at = (y * width + x) * 4;
				return (
					Math.abs(data[at] - r) > ink ||
					Math.abs(data[at + 1] - g) > ink ||
					Math.abs(data[at + 2] - b) > ink
				);
			};
			for (let y0 = near.y1; y0 < near.y2; y0++) {
				for (let x0 = near.x1; x0 < near.x2; x0++) {
					if (inBox(x0, y0)) {
						x0 = box.x2 - 1;
						continue;
					}
					const first = (y0 - near.y1) * w + (x0 - near.x1);
					if (seen[first] || !isInk(x0, y0)) continue;
					seen[first] = 1;
					const line = [first];
					let [touches, goesOn] = [false, false];
					let [left, right, top, bottom] = [x0, x0, y0, y0];
					for (let i = 0; i < line.length; i++) {
						const x = (line[i] % w) + near.x1;
						const y = Math.floor(line[i] / w) + near.y1;
						left = Math.min(left, x);
						right = Math.max(right, x);
						top = Math.min(top, y);
						bottom = Math.max(bottom, y);
						for (let dy = -1; dy <= 1; dy++) {
							for (let dx = -1; dx <= 1; dx++) {
								const [nx, ny] = [x + dx, y + dy];
								if (nx < near.x1 || nx >= near.x2 || ny < near.y1 || ny >= near.y2) {
									// At the wall it ends; anywhere else it may go on.
									if (nx >= limit.x1 && nx < limit.x2 && ny >= limit.y1 && ny < limit.y2)
										goesOn ||= isInk(nx, ny);
									continue;
								}
								if (inBox(nx, ny)) {
									touches = true;
									continue;
								}
								const at = (ny - near.y1) * w + (nx - near.x1);
								if (seen[at] || !isInk(nx, ny)) continue;
								seen[at] = 1;
								line.push(at);
							}
						}
					}
					const long = Math.max(right - left, bottom - top) > slack * 2;
					if (goesOn || !(touches || long)) continue;
					for (const at of line) {
						const x = (at % w) + near.x1;
						const y = Math.floor(at / w) + near.y1;
						// With the soft edge of the line.
						for (let ny = Math.max(near.y1, y - 1); ny <= Math.min(near.y2 - 1, y + 1); ny++)
							for (let nx = Math.max(near.x1, x - 1); nx <= Math.min(near.x2 - 1, x + 1); nx++)
								paint(ny * width + nx);
					}
				}
			}
		}
	}
	return cover;
}
