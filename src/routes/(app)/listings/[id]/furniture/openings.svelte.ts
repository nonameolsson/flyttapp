import {
	doorKey,
	lengthInCm,
	parseDoorWidth,
	type PlanDoor,
	type Point,
	type Room
} from '#lib/furniture.ts';
import { m } from '#lib/paraglide/messages.js';
import { doorName } from '#lib/plan-doors.ts';
import { DOOR_M, isBalcony, type HomeModel, type Line } from '#lib/plan-model.ts';
import {
	balconyWalls,
	doorOn,
	doorWalls,
	freeSpot,
	leftOut,
	MAX_OPENINGS,
	middleOf,
	middleOn,
	movedBalcony,
	NEW_WINDOW_CM,
	wallAt,
	WINDOW_CM,
	windowCm,
	windowOn,
	windowWalls,
	withBalcony,
	type Drawing,
	type Wall
} from '#lib/plan-openings.ts';

type Window = { id: string; line: Line; cm: number };
type Door = { id: string; at: Point; was: Point | null; cm: number | null; isFront: boolean };
type Draft = { windows: Window[]; doors: Door[]; rooms: Room[] };

/** Something on a wall, as the drawing shows it and the tools name it. */
export type Thing = {
	id: string;
	kind: 'window' | 'door' | 'balcony';
	label: string;
	at: Point;
	/** What it covers of the drawing; a window or a door is a line. */
	box: Line;
	/** No wall is near enough, so it is missing in 3D. */
	left: boolean;
};

type From = {
	/** The rooms as they are drawn, before measurements correct them. */
	rooms: () => Room[];
	windows: () => Line[];
	doors: () => Point[];
	/** What the household has said about the doors. */
	said: () => PlanDoor[];
	drawingCm: () => number | null;
	ratio: () => number | null;
	/** The home as the page shows it, with other rooms, doors and windows. */
	model: (rooms: Room[], doors: Point[], windows: Line[]) => HomeModel | null;
};

const SIDE = {
	x1: m.opening_wall_left,
	x2: m.opening_wall_right,
	z1: m.opening_wall_top,
	z2: m.opening_wall_bottom
};

/**
 * Windows, doors and the balcony while a member corrects them (issue #399, spec 7.21). What is
 * moved goes to the nearest wall, so a drag need not be exact, and nothing is saved until the
 * member says so.
 */
export class Openings {
	#from: From;
	#draft = $state.raw<Draft | null>(null);
	#began = '';
	#count = 0;
	/** What is moved with the arrows, by its id. */
	chosen = $state<string | null>(null);
	/** How everything stood before the balcony was moved, so that a long drag loses nothing. */
	#before = $state.raw<{ id: string; draft: Draft; home: HomeModel } | null>(null);

	constructor(from: From) {
		this.#from = from;
	}

	readonly open = $derived(this.#draft !== null);
	/** What the page shows instead of what is saved; null outside the correction. */
	readonly rooms = $derived(this.#draft?.rooms ?? null);
	readonly windows = $derived(this.#draft?.windows.map(({ line }) => line) ?? null);
	readonly doors = $derived(this.#draft?.doors.map(({ at }) => at) ?? null);
	readonly said = $derived(
		this.#draft?.doors.map(({ at, cm, isFront }): PlanDoor => ({
			...at,
			width_cm: cm,
			is_front: isFront
		})) ?? null
	);

	start() {
		const { rooms, windows, doors, said } = this.#from;
		const drawing = this.#drawing;
		if (!drawing) return;
		this.#draft = {
			rooms: rooms().map((room) => ({ ...room })),
			windows: windows().map((line, i) => ({
				id: `window-${i}`,
				line,
				cm: windowCm(line, drawing)
			})),
			doors: doors().map(({ x, y }, i) => {
				const known = said().find((door) => doorKey(door) === doorKey({ x, y }));
				return {
					id: `door-${i}`,
					at: { x, y },
					was: { x, y },
					cm: known?.width_cm ?? null,
					isFront: known?.is_front ?? false
				};
			})
		};
		this.#count = this.#draft.windows.length + this.#draft.doors.length;
		this.#began = JSON.stringify(this.#draft);
		this.#before = null;
		this.chosen = null;
	}
	stop() {
		this.#draft = null;
		this.chosen = null;
	}

	readonly unsaved = $derived.by(
		() => this.#draft !== null && JSON.stringify(this.#draft) !== this.#began
	);
	/** What the form sends; an empty field is not changed. */
	readonly sent = $derived.by(() => {
		if (!this.#draft) return { windows: '', doors: '', rooms: '' };
		const before = JSON.parse(this.#began) as Draft;
		const { windows, doors, rooms } = this.#draft;
		const changed = <T>(now: T, then: T, text: () => unknown) =>
			JSON.stringify(now) === JSON.stringify(then) ? '' : JSON.stringify(text());
		const lines = ({ windows }: Draft) => windows.map(({ line }) => line);
		return {
			windows: changed(lines(this.#draft), lines(before), () => windows.map(({ line }) => line)),
			doors: changed(doors, before.doors, () =>
				doors.map(({ id, at, was, cm }) => {
					const known = before.doors.find((door) => door.id === id);
					return { ...at, was, ...(cm !== (known?.cm ?? null) && { width_cm: cm }) };
				})
			),
			rooms: changed(rooms, before.rooms, () => rooms)
		};
	});

	get #drawing(): Drawing | null {
		const [drawingCm, ratio] = [this.#from.drawingCm(), this.#from.ratio()];
		return drawingCm && ratio ? { drawingCm, ratio } : null;
	}
	#modelOf({ rooms, windows, doors }: Draft) {
		return this.#from.model(
			rooms,
			doors.map(({ at }) => at),
			windows.map(({ line }) => line)
		);
	}
	readonly #home = $derived.by(() => this.#draft && this.#modelOf(this.#draft));
	/** Only other rooms give other walls. */
	readonly #bare = $derived.by(() => this.rooms && this.#from.model(this.rooms, [], []));
	readonly #windowWalls = $derived(this.#bare ? windowWalls(this.#bare) : []);
	readonly #doorWalls = $derived(this.#bare ? doorWalls(this.#bare) : []);

	#wallText(walls: Wall[], wall: Wall): string {
		const room = this.rooms?.[wall.room]?.name ?? '';
		const text = `${room}, ${SIDE[wall.side]()}`;
		const alike = walls.filter((one) => one.room === wall.room && one.side === wall.side);
		return alike.length > 1 ? `${text} (${alike.indexOf(wall) + 1})` : text;
	}

	readonly things = $derived.by((): Thing[] => {
		const [draft, home, drawing] = [this.#draft, this.#home, this.#drawing];
		if (!draft || !home || !drawing) return [];
		const left = leftOut(home, draft.windows, draft.doors);
		const front = draft.doors.findIndex(({ isFront }) => isFront);
		const windows = draft.windows.map(({ id, line }, i): Thing => {
			const at = middleOf(line);
			const wall = wallAt(this.#windowWalls, at, drawing);
			const isLeft = left.windows.includes(i) || !wall;
			return {
				id,
				kind: 'window',
				label: isLeft
					? m.opening_window_left({ n: i + 1 })
					: m.opening_window_on({ wall: this.#wallText(this.#windowWalls, wall) }),
				at,
				box: line,
				left: isLeft
			};
		});
		const doors = draft.doors.map(({ id, at, cm }, i): Thing => {
			const passage = home.passages.find(({ door }) => door === i);
			const half = (cm ?? DOOR_M * 100) / 2 / drawing.drawingCm;
			const [x, y] = passage?.across === 'x' ? [0, half * drawing.ratio] : [half, 0];
			return {
				id,
				kind: 'door',
				label: passage
					? doorName(home.passages, passage, draft.rooms, front < 0 ? null : front)
					: m.opening_door_left({ n: i + 1 }),
				at,
				box: { x1: at.x - x, y1: at.y - y, x2: at.x + x, y2: at.y + y },
				left: !passage
			};
		});
		const balconies = draft.rooms.flatMap(({ name, x1, y1, x2, y2 }, i): Thing[] =>
			isBalcony(name)
				? [
						{
							id: `balcony-${i}`,
							kind: 'balcony',
							label: name,
							at: middleOf({ x1, y1, x2, y2 }),
							box: { x1, y1, x2, y2 },
							left: false
						}
					]
				: []
		);
		// What is small lies over what is large.
		return [...balconies, ...windows, ...doors];
	});
	readonly thing = $derived(this.things.find(({ id }) => id === this.chosen) ?? null);
	readonly missing = $derived(this.things.filter(({ left }) => left));

	#wallsFor({ id, kind }: Pick<Thing, 'id' | 'kind'>): Wall[] {
		if (kind === 'window') return this.#windowWalls;
		if (kind === 'door') return this.#doorWalls;
		const [drawing, home] = [this.#drawing, this.#unmoved(id)?.home];
		return drawing && home ? balconyWalls(home, this.#roomOf(id), drawing) : [];
	}
	#roomOf = (id: string) => Number(id.split('-')[1]);
	/** The home before this balcony was moved. */
	#unmoved(id: string) {
		if (this.#before?.id === id) return this.#before;
		return this.#draft && this.#home ? { id, draft: this.#draft, home: this.#home } : null;
	}

	/** The chosen balcony reaches outside the drawing, where nothing can be kept. */
	readonly isCut = $derived.by(() => {
		const [id, draft, drawing] = [this.chosen, this.#draft, this.#drawing];
		if (!draft || !drawing || !id || this.#before?.id !== id) return false;
		const i = this.#roomOf(id);
		const m2 = ({ x1, y1, x2, y2 }: Room) => (x2 - x1) * (y2 - y1);
		return m2(draft.rooms[i]) < m2(this.#before.draft.rooms[i]) * 0.97;
	});

	/** The walls that what is chosen can be on, for those who do not drag; `now` is the one it is on. */
	readonly walls = $derived.by(() => {
		const [thing, drawing] = [this.thing, this.#drawing];
		if (!thing || !drawing) return { now: -1, all: [] as string[] };
		const walls = this.#wallsFor(thing);
		const now = thing.left ? null : wallAt(walls, thing.at, drawing);
		return {
			now: now ? walls.indexOf(now) : -1,
			all: walls.map((wall) => this.#wallText(walls, wall))
		};
	});
	toWall(index: number) {
		const [thing, drawing] = [this.thing, this.#drawing];
		const wall = thing && this.#wallsFor(thing)[index];
		if (thing && wall && drawing) this.#put(thing, wall, middleOn(wall, drawing));
	}

	/** To the wall nearest a spot on the drawing. */
	move(id: string, to: Point) {
		const thing = this.things.find((one) => one.id === id);
		const drawing = this.#drawing;
		const wall = thing && drawing && wallAt(this.#wallsFor(thing), to, drawing);
		if (wall) this.#put(thing, wall, to);
	}
	#put({ id, kind }: Thing, wall: Wall, to: Point) {
		const [draft, drawing] = [this.#draft, this.#drawing];
		if (!draft || !drawing) return;
		if (kind === 'balcony') return this.#putBalcony(id, wall, to, drawing);
		this.#before = null;
		this.#draft =
			kind === 'window'
				? {
						...draft,
						windows: draft.windows.map((one) =>
							one.id === id ? { ...one, line: windowOn(wall, to, one.cm, drawing) } : one
						)
					}
				: {
						...draft,
						doors: draft.doors.map((one) =>
							one.id === id ? { ...one, at: doorOn(wall, to, one.cm, drawing) } : one
						)
					};
	}
	#putBalcony(id: string, wall: Wall, to: Point, drawing: Drawing) {
		const before = this.#unmoved(id);
		if (!before) return;
		this.#before = before;
		const [{ draft, home }, i] = [before, this.#roomOf(id)];
		const rooms = movedBalcony(draft.rooms, home, i, wall, to, drawing);
		const after = this.#from.model(rooms, [], []);
		if (!after) return;
		const lines = draft.windows.map(({ line }) => line);
		const spots = draft.doors.map(({ at }) => at);
		const carried = withBalcony(home, after, i, lines, spots, drawing);
		this.#draft = {
			rooms,
			windows: draft.windows.map((one, n) => ({ ...one, line: carried.windows[n] })),
			doors: draft.doors.map((one, n) => ({ ...one, at: carried.doors[n] }))
		};
	}

	readonly isFull = $derived({
		window: (this.#draft?.windows.length ?? 0) >= MAX_OPENINGS,
		door: (this.#draft?.doors.length ?? 0) >= MAX_OPENINGS
	});
	/** A new one, on the longest wall with room for it until a member says where. */
	add(kind: 'window' | 'door'): boolean {
		const [draft, drawing] = [this.#draft, this.#drawing];
		if (!draft || !drawing || this.isFull[kind]) return false;
		const cm = kind === 'window' ? NEW_WINDOW_CM : DOOR_M * 100;
		const walls = kind === 'window' ? this.#windowWalls : this.#doorWalls;
		const taken = [
			...draft.windows.map(({ line }) => middleOf(line)),
			...draft.doors.map(({ at }) => at)
		];
		const spot = freeSpot(walls, taken, cm, drawing);
		if (!spot) return false;
		const id = `${kind}-${this.#count++}`;
		this.#before = null;
		this.#draft =
			kind === 'window'
				? {
						...draft,
						windows: [...draft.windows, { id, line: windowOn(spot.wall, spot.at, cm, drawing), cm }]
					}
				: {
						...draft,
						doors: [
							...draft.doors,
							{
								id,
								at: doorOn(spot.wall, spot.at, null, drawing),
								was: null,
								cm: null,
								isFront: false
							}
						]
					};
		this.chosen = id;
		return true;
	}
	remove(id: string) {
		if (!this.#draft) return;
		const { windows, doors, rooms } = this.#draft;
		const others = <T extends { id: string }>(all: T[]) => all.filter((one) => one.id !== id);
		this.#before = null;
		this.#draft = { rooms, windows: others(windows), doors: others(doors) };
		if (this.chosen === id) this.chosen = null;
	}

	/** The chosen one's width in cm; null for a door that nobody has measured. */
	readonly width = $derived.by(() => {
		const [draft, id] = [this.#draft, this.chosen];
		return (
			draft?.windows.find((one) => one.id === id)?.cm ??
			draft?.doors.find((one) => one.id === id)?.cm ??
			null
		);
	});
	/** As it is typed; false when it is no width. */
	resize(typed: string): boolean {
		const [thing, draft, drawing] = [this.thing, this.#draft, this.#drawing];
		if (!thing || !draft || !drawing) return true;
		if (thing.kind === 'door') {
			const cm = parseDoorWidth(typed);
			if (cm === undefined) return false;
			this.#draft = {
				...draft,
				doors: draft.doors.map((one) => (one.id === thing.id ? { ...one, cm } : one))
			};
		} else {
			const cm = lengthInCm(typed, 'cm');
			if (cm === null || cm < WINDOW_CM.min || cm > WINDOW_CM.max) return false;
			this.#draft = {
				...draft,
				windows: draft.windows.map((one) => (one.id === thing.id ? { ...one, cm } : one))
			};
		}
		this.#before = null;
		if (!thing.left) this.move(thing.id, thing.at);
		return true;
	}
}
