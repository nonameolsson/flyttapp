import {
	doorKey,
	lengthInCm,
	MAX_ROOMS,
	movedRoom,
	OUTSIDE,
	newRoom,
	parseDoorWidth,
	resizedRoom,
	type PlanDoor,
	type Point,
	type Room
} from '#lib/furniture.ts';
import { m } from '#lib/paraglide/messages.js';
import type { KeptOpenings, OpeningsDraft as Draft } from '#lib/kept-openings.ts';
import { doorName } from '#lib/plan-doors.ts';
import { DOOR_M, isBalcony, type HomeModel, type Line } from '#lib/plan-model.ts';
import { likelyFront } from '#lib/plan-way.ts';
import {
	balconySpot,
	balconyWalls,
	doorBox,
	doorOn,
	doorWalls,
	freeSpot,
	isNearWall,
	leftOut,
	MAX_OPENINGS,
	middleOf,
	middleOn,
	movedBalcony,
	nearestOn,
	NEW_WINDOW_CM,
	runsAlong,
	stepped,
	wallAt,
	wallTowards,
	WINDOW_CM,
	windowCm,
	windowOn,
	windowWalls,
	withBalcony,
	withNewBalcony,
	withRoomSides,
	type Drawing,
	type Mark,
	type Wall,
	type Way
} from '#lib/plan-openings.ts';
import {
	isDeclined,
	placeSuggestion,
	type Declined,
	type Placed,
	type Suggestion
} from '#lib/plan-photos.ts';

type Before = { id: string; draft: Draft; home: HomeModel };
/** How everything stood, to go back to. */
type Step = { draft: Draft; before: Before | null; chosen: string | null };
/** Changes of the same kind this close are undone together. */
const ROW_MS = 1_000;
/** A room this near a wall is a balcony on that wall. */
const BESIDE_M = 1;
/** Only a balcony may be outside the drawing: the home itself is on it. */
const outOf = ({ name }: Room) => (isBalcony(name) ? OUTSIDE : 0);

type Kind = 'room' | 'window' | 'door' | 'balcony';
/** A room, or something on a wall, as the drawing shows it and the tools name it. */
export type Thing = {
	id: string;
	kind: Kind;
	label: string;
	/** What the arrows say that they move, and what the next tap says where to put. */
	moves: string;
	aimed: string;
	at: Point;
	/** What it covers of the drawing; a window or a door is a line. */
	box: Line;
	/** No wall is near enough, so it is missing in 3D. */
	left: boolean;
	/** Its number among those, which is on the drawing too. */
	n: number | null;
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
 * Rooms, windows, doors and the balcony while a member corrects them, all at once (issue #399,
 * spec 7.21). A room goes where it is put; the rest goes to the nearest wall, so a drag need not
 * be exact. Nothing is saved until the member says so.
 */
export class Openings {
	#from: From;
	#draft = $state.raw<Draft | null>(null);
	#began = '';
	#count = 0;
	/** What is moved with the arrows, by its id. */
	chosen = $state<string | null>(null);
	/** How everything stood before the balcony was moved, so that a long drag loses nothing. */
	#before = $state.raw<Before | null>(null);
	#past = $state.raw<Step[]>([]);
	/** The last change: one more of its kind right after it is part of it. */
	#last: { key: string; when: number; isGoing: boolean } | null = null;
	/** Goes up as something is undone, so that a typed field is filled in again. */
	undone = $state(0);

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

	/** With what was not saved when the page was loaded again, if nothing has been saved since. */
	start(kept?: KeptOpenings) {
		const { rooms, windows, doors, said } = this.#from;
		const drawing = this.drawing;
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
		this.#past = [];
		this.#last = null;
		this.chosen = null;
		if (!kept) return;
		if (kept.began !== this.#began) return this.stop();
		this.#draft = kept.draft;
		this.#count = kept.count;
	}
	stop() {
		this.#draft = null;
		this.#past = [];
		this.chosen = null;
	}
	/** What a reload would lose; null when there is nothing. */
	readonly kept = $derived.by((): KeptOpenings | null =>
		this.#draft && this.unsaved
			? { began: this.#began, draft: this.#draft, count: this.#count }
			: null
	);

	/** It goes on with the last change, and is undone together with it. */
	#isRow(key: string) {
		const last = this.#last;
		return last?.key === key && (last.isGoing || performance.now() - last.when < ROW_MS);
	}
	/** Every change goes through here, so that it can be undone; `done` once it is let go of. */
	#change(key: string, draft: Draft, before: Before | null = null, done = true) {
		const now = this.#draft;
		if (!now) return;
		const when = performance.now();
		const isSame = this.#isRow(key);
		if (JSON.stringify(now) === JSON.stringify(draft)) {
			if (isSame) this.#last = { key, when, isGoing: !done };
			return;
		}
		if (!isSame)
			this.#past = [...this.#past, { draft: now, before: this.#before, chosen: this.chosen }];
		this.#last = { key, when, isGoing: !done };
		this.#before = before;
		this.#draft = draft;
	}
	readonly canUndo = $derived(this.#past.length > 0);
	/** How many changes can be undone. */
	readonly changes = $derived(this.#past.length);
	undo() {
		const last = this.#past.at(-1);
		if (!last) return;
		this.#past = this.#past.slice(0, -1);
		this.#last = null;
		this.#before = last.before;
		this.#draft = last.draft;
		this.chosen = last.chosen;
		this.undone += 1;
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

	get drawing(): Drawing | null {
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
		const [draft, home, drawing] = [this.#draft, this.#home, this.drawing];
		if (!draft || !home || !drawing) return [];
		const left = leftOut(home, draft.windows, draft.doors);
		const numbers = [
			...left.windows.map((i) => `window-${i}`),
			...left.doors.map((i) => `door-${i}`)
		];
		const numberOf = (kind: Kind, i: number) => numbers.indexOf(`${kind}-${i}`) + 1 || null;
		const front = draft.doors.findIndex(({ isFront }) => isFront);
		const windows = draft.windows.map(({ id, line }, i): Thing => {
			const at = middleOf(line);
			const n = numberOf('window', i);
			const wall = n ? null : wallAt(this.#windowWalls, at, drawing);
			const place = wall && this.#wallText(this.#windowWalls, wall);
			return {
				id,
				kind: 'window',
				label: place ? m.opening_window_on({ wall: place }) : m.opening_window_left({ n: n ?? '' }),
				moves: place ? m.opening_window_move({ wall: place }) : m.opening_window_move_bare(),
				aimed: m.opening_window_aim(),
				at,
				box: line,
				left: !place,
				n
			};
		});
		const doors = draft.doors.map(({ id, at, cm }, i): Thing => {
			const passage = home.passages.find(({ door }) => door === i);
			const n = passage ? null : numberOf('door', i);
			const label = passage
				? doorName(home.passages, passage, draft.rooms, front < 0 ? null : front)
				: m.opening_door_left({ n: n ?? '' });
			return {
				id,
				kind: 'door',
				label,
				moves: passage ? m.opening_move({ name: label }) : m.opening_door_move_bare(),
				aimed: m.opening_door_aim(),
				at,
				box: doorBox(at, cm, passage?.across, drawing),
				left: !passage,
				n
			};
		});
		const rooms = draft.rooms.map(({ name, x1, y1, x2, y2 }, i): Thing => {
			const label = name.trim() || m.fit_room_new();
			return {
				id: `room-${i}`,
				kind: isBalcony(name) ? 'balcony' : 'room',
				label,
				moves: m.opening_move({ name: label }),
				aimed: isBalcony(name) ? m.opening_balcony_aim() : m.fit_aim_how({ name: label }),
				at: middleOf({ x1, y1, x2, y2 }),
				box: { x1, y1, x2, y2 },
				left: false,
				n: null
			};
		});
		// What is small lies over what is large.
		return [...rooms, ...windows, ...doors];
	});
	readonly thing = $derived(this.things.find(({ id }) => id === this.chosen) ?? null);
	readonly missing = $derived(this.things.filter(({ left }) => left));

	#wallsFor({ id, kind }: Pick<Thing, 'id' | 'kind'>): Wall[] {
		if (kind === 'window') return this.#windowWalls;
		if (kind === 'door') return this.#doorWalls;
		if (kind === 'room') return [];
		const [drawing, home] = [this.drawing, this.#unmoved(id)?.home];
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
		const [id, draft, drawing] = [this.chosen, this.#draft, this.drawing];
		if (!draft || !drawing || !id || this.#before?.id !== id) return false;
		const i = this.#roomOf(id);
		const m2 = ({ x1, y1, x2, y2 }: Room) => (x2 - x1) * (y2 - y1);
		return m2(draft.rooms[i]) < m2(this.#before.draft.rooms[i]) * 0.97;
	});

	/** The walls that what is chosen can be on, for those who do not drag; `now` is the one it is on. */
	readonly walls = $derived.by(() => {
		const [thing, drawing] = [this.thing, this.drawing];
		if (!thing || !drawing) return { now: -1, all: [] as string[] };
		const walls = this.#wallsFor(thing);
		const nearest = thing.left ? null : wallAt(walls, thing.at, drawing);
		const isOn =
			thing.kind !== 'balcony' || (nearest && this.#isBeside(thing.id, nearest, drawing));
		const now = isOn ? nearest : null;
		return {
			now: now ? walls.indexOf(now) : -1,
			all: walls.map((wall) => this.#wallText(walls, wall))
		};
	});
	toWall(index: number) {
		const [thing, drawing] = [this.thing, this.drawing];
		const wall = thing && this.#wallsFor(thing)[index];
		if (thing && wall && drawing)
			this.#put(thing, wall, middleOn(wall, drawing), `wall ${thing.id}`);
	}

	/** A room goes to a spot on the drawing, and anything else to the wall nearest it. */
	move(id: string, to: Point, done = true) {
		const [thing, drawing] = [this.things.find((one) => one.id === id), this.drawing];
		if (!thing || !drawing) return;
		const isThere = to.x === thing.at.x && to.y === thing.at.y && !thing.left;
		// A held arrow or a drag ends where it is.
		if (isThere) {
			if (done && this.#last) this.#last.isGoing = false;
			return;
		}
		if (thing.kind === 'room') {
			this.#changeRoom(
				id,
				(room) => {
					const [w, h] = [room.x2 - room.x1, room.y2 - room.y1];
					return movedRoom(room, { x: to.x - w / 2, y: to.y - h / 2 }, outOf(room));
				},
				`move ${id}`,
				done
			);
			return;
		}
		const wall = wallAt(this.#wallsFor(thing), to, drawing);
		if (wall) this.#put(thing, wall, to, `move ${id}`, done);
	}
	#changeRoom(id: string, change: (room: Room) => Room, key: string, done = true) {
		const [draft, drawing, i] = [this.#draft, this.drawing, this.#roomOf(id)];
		if (!draft?.rooms[i] || !drawing) return;
		const room = change(draft.rooms[i]);
		// From where this drag began, so that its steps do not leave a window behind.
		const from = (this.#isRow(key) && this.#past.at(-1)?.draft) || draft;
		const { windows, doors } = withRoomSides(
			from.rooms,
			i,
			room,
			from.windows.map(({ line }) => line),
			from.doors.map(({ at }) => at),
			drawing
		);
		const next: Draft = {
			rooms: draft.rooms.with(i, room),
			windows: from.windows.map((one, n) => ({ ...one, line: windows[n] })),
			doors: from.doors.map((one, n) => ({ ...one, at: doors[n] }))
		};
		this.#change(key, next, null, done);
	}
	/** A corner of a room or a balcony to another spot. */
	stretch(id: string, corner: 0 | 1, to: Point, done = true) {
		this.#changeRoom(
			id,
			(room) => resizedRoom(room, corner, to, outOf(room)),
			`corner ${corner} ${id}`,
			done
		);
	}
	rename(id: string, name: string) {
		this.#changeRoom(id, (room) => ({ ...room, name }), `name ${id}`);
	}
	/** The chosen room's own name, as it is typed. */
	readonly name = $derived.by(() => {
		const [draft, id] = [this.#draft, this.chosen];
		return (id?.startsWith('room-') && draft?.rooms[this.#roomOf(id)]?.name) || '';
	});
	/** A room without a name, which cannot be saved. */
	readonly nameless = $derived.by(() => {
		const i = this.#draft?.rooms.findIndex(({ name }) => name.trim() === '') ?? -1;
		return i < 0 ? null : `room-${i}`;
	});
	#isBeside(id: string, wall: Wall, drawing: Drawing, room = this.#draft?.rooms[this.#roomOf(id)]) {
		if (!room) return false;
		const [w, d] = [room.x2 - room.x1, (room.y2 - room.y1) / drawing.ratio];
		const half = (Math.min(w, d) * drawing.drawingCm) / 200;
		return isNearWall(wall, middleOf(room), half + BESIDE_M, drawing);
	}
	/** A room that is a balcony goes to the wall beside it, as it is rarely drawn right up to one. */
	toBalcony(id: string) {
		const [now, drawing, i] = [this.#draft, this.drawing, this.#roomOf(id)];
		if (!now?.rooms[i] || !drawing) return;
		const room = { ...now.rooms[i], name: m.fit_room_balcony_name() };
		const draft = { ...now, rooms: now.rooms.with(i, room) };
		const home = this.#modelOf(draft);
		const key = `balcony ${id}`;
		const at = middleOf(room);
		const wall = home && wallAt(balconyWalls(home, i, drawing), at, drawing);
		if (home && wall && this.#isBeside(id, wall, drawing, room))
			this.#putBalcony(id, wall, at, drawing, key, true, { id, draft, home });
		else this.#change(key, draft);
	}

	/** One press on an arrow: along the wall, or to the next wall in its direction. */
	#next(thing: Thing, way: Way, cm: number, drawing: Drawing) {
		const walls = this.#wallsFor(thing);
		const wall = thing.left ? null : wallAt(walls, thing.at, drawing);
		if (wall && runsAlong(wall, way)) {
			const at = stepped(thing.at, way, cm, drawing);
			if (this.#goes(thing, wall, at, way, drawing)) return { wall, at, isAlong: true };
		}
		const from = wall ? nearestOn(wall, thing.at, drawing) : thing.at;
		const next = wallTowards(walls, from, way, drawing);
		return next && { ...next, isAlong: false };
	}
	/** It is not at the end of its wall. */
	#goes({ id, kind }: Thing, wall: Wall, to: Point, way: Way, drawing: Drawing): boolean {
		const draft = this.#draft;
		if (!draft) return false;
		const ahead = (now: Point, then: Point) =>
			(now.x - then.x) * way[0] + (now.y - then.y) * way[1] > 1e-4;
		if (kind === 'balcony') {
			const [before, i] = [this.#unmoved(id), this.#roomOf(id)];
			if (!before) return false;
			const rooms = movedBalcony(before.draft.rooms, before.home, i, wall, to, drawing);
			return ahead(middleOf(rooms[i]), middleOf(draft.rooms[i]));
		}
		const window = draft.windows.find((one) => one.id === id);
		if (window)
			return ahead(middleOf(windowOn(wall, to, window.cm, drawing)), middleOf(window.line));
		const door = draft.doors.find((one) => one.id === id);
		return door !== undefined && ahead(doorOn(wall, to, door.cm, drawing), door.at);
	}
	canStep(id: string, way: Way, cm: number): boolean {
		const [thing, drawing] = [this.things.find((one) => one.id === id), this.drawing];
		return Boolean(thing && drawing && this.#next(thing, way, cm, drawing));
	}
	/** An arrow that is held down stops at the end of the wall. */
	step(id: string, way: Way, cm: number, done = true) {
		const [thing, drawing] = [this.things.find((one) => one.id === id), this.drawing];
		const next = thing && drawing && this.#next(thing, way, cm, drawing);
		if (thing && next && (done || next.isAlong))
			this.#put(thing, next.wall, next.at, `move ${id}`, done);
	}

	#put({ id, kind }: Thing, wall: Wall, to: Point, key: string, done = true) {
		const [draft, drawing] = [this.#draft, this.drawing];
		if (!draft || !drawing) return;
		if (kind === 'balcony') return this.#putBalcony(id, wall, to, drawing, key, done);
		const next: Draft =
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
		this.#change(key, next, null, done);
	}
	#putBalcony(
		id: string,
		wall: Wall,
		to: Point,
		drawing: Drawing,
		key: string,
		done: boolean,
		before = this.#unmoved(id)
	) {
		if (!before) return;
		const [{ draft, home }, i] = [before, this.#roomOf(id)];
		const rooms = movedBalcony(draft.rooms, home, i, wall, to, drawing);
		const after = this.#from.model(rooms, [], []);
		if (!after) return;
		const lines = draft.windows.map(({ line }) => line);
		const spots = draft.doors.map(({ at }) => at);
		const carried = withBalcony(home, after, i, lines, spots, drawing);
		const next: Draft = {
			rooms,
			windows: draft.windows.map((one, n) => ({ ...one, line: carried.windows[n] })),
			doors: draft.doors.map((one, n) => ({ ...one, at: carried.doors[n] }))
		};
		this.#change(key, next, before, done);
	}

	readonly isFull = $derived({
		window: (this.#draft?.windows.length ?? 0) >= MAX_OPENINGS,
		door: (this.#draft?.doors.length ?? 0) >= MAX_OPENINGS,
		room: (this.#draft?.rooms.length ?? 0) >= MAX_ROOMS,
		balcony: (this.#draft?.rooms.length ?? 0) >= MAX_ROOMS
	});
	/** There are rooms, and so walls for the rest to be on. */
	readonly hasWalls = $derived(this.#windowWalls.length > 0);
	#addRoom(name: string) {
		const draft = this.#draft;
		if (!draft) return false;
		const id = `room-${draft.rooms.length}`;
		this.#change(`add ${id}`, { ...draft, rooms: [...draft.rooms, newRoom(name, draft.rooms)] });
		this.chosen = id;
		return true;
	}
	/** Where said, else outside the door that has nothing outside it, where there is one. */
	#addBalcony(drawing: Drawing, to: { wall: Wall; at: Point } | null = null) {
		const [draft, home] = [this.#draft, this.#home];
		const name = m.fit_room_balcony_name();
		if (!draft || !home) return this.#addRoom(name);
		const { balcony, ...fresh } = withNewBalcony(draft.rooms, home, name, drawing);
		const front = draft.doors.findIndex(({ isFront }) => isFront);
		const spot =
			to ??
			balconySpot(
				home,
				balconyWalls(fresh.home, balcony, drawing),
				front < 0 ? likelyFront(home) : front,
				drawing
			);
		if (!spot) return this.#addRoom(name);
		const id = `room-${balcony}`;
		const before = { id, draft: { ...draft, rooms: fresh.rooms }, home: fresh.home };
		this.#putBalcony(id, spot.wall, spot.at, drawing, `add ${id}`, true, before);
		this.chosen = id;
		return true;
	}
	/** A new one, where it most likely is until a member says where. */
	add(kind: Kind, to: { wall: Wall; at: Point } | null = null): boolean {
		const [draft, drawing] = [this.#draft, this.drawing];
		if (!draft || !drawing || this.isFull[kind]) return false;
		if (kind === 'room') return this.#addRoom(m.fit_room_new());
		if (kind === 'balcony') return this.#addBalcony(drawing, to);
		const cm = kind === 'window' ? NEW_WINDOW_CM : DOOR_M * 100;
		const walls = kind === 'window' ? this.#windowWalls : this.#doorWalls;
		const taken = [
			...draft.windows.map(({ line }) => middleOf(line)),
			...draft.doors.map(({ at }) => at)
		];
		const spot = to ?? freeSpot(walls, taken, cm, drawing);
		if (!spot) return false;
		const id = `${kind}-${this.#count++}`;
		const next: Draft =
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
		this.#change(`add ${id}`, next);
		this.chosen = id;
		return true;
	}
	remove(id: string) {
		if (!this.#draft) return;
		const { windows, doors, rooms } = this.#draft;
		const others = <T extends { id: string }>(all: T[]) => all.filter((one) => one.id !== id);
		const isRoom = id.startsWith('room-');
		this.#change(`remove ${id}`, {
			rooms: isRoom ? rooms.toSpliced(this.#roomOf(id), 1) : rooms,
			windows: others(windows),
			doors: others(doors)
		});
		// Rooms are known by their order, so another one may have its id now.
		if (isRoom || this.chosen === id) this.chosen = null;
	}

	// ---- What photos suggest ----

	/** Where a suggestion goes on the plan as it is now; null when there is nothing to ask about. */
	placed(suggestion: Suggestion, declined: Declined[]): Placed | null {
		const [draft, home, drawing] = [this.#draft, this.#home, this.drawing];
		if (!draft || !home || !drawing || isDeclined(suggestion, declined, drawing)) return null;
		return placeSuggestion(
			suggestion,
			{
				rooms: draft.rooms,
				windows: draft.windows.map(({ line }) => line),
				doors: draft.doors.map(({ at }) => at)
			},
			home,
			{
				window: this.#windowWalls,
				door: this.#doorWalls,
				balcony: (i) => {
					if (i !== null) return this.#wallsFor({ id: `room-${i}`, kind: 'balcony' });
					const fresh = withNewBalcony(draft.rooms, home, '', drawing);
					return balconyWalls(fresh.home, fresh.balcony, drawing);
				}
			},
			drawing
		);
	}
	/** What a suggestion is about: the wall it is on, or the window or door that is there. */
	nameOf(placed: Placed): string {
		if (placed.kind === 'mirrored') return '';
		if ('index' in placed) {
			const thing = this.things.find(({ id }) => id === this.#idOf(placed));
			const wall = thing?.kind === 'window' && wallAt(this.#windowWalls, thing.at, this.drawing!);
			return wall ? this.#wallText(this.#windowWalls, wall) : (thing?.label ?? '');
		}
		return this.#wallText(
			placed.kind === 'door_missing' ? this.#doorWalls : this.#windowWalls,
			placed.wall
		);
	}
	#idOf({ kind, index }: Placed & { index: number }) {
		const all = kind === 'window_extra' ? this.#draft?.windows : this.#draft?.doors;
		return all?.[index]?.id ?? '';
	}
	/** Shown on the drawing while it is asked about. */
	markOf(placed: Placed, { at }: Suggestion): Mark | null {
		const [draft, home, drawing] = [this.#draft, this.#home, this.drawing];
		if (!draft || !home || !drawing || placed.kind === 'mirrored') return null;
		if ('index' in placed) {
			const thing = this.things.find(({ id }) => id === this.#idOf(placed));
			if (!thing) return null;
			const kind = placed.kind === 'window_extra' ? 'window' : 'door';
			return { kind, box: thing.box, gone: true, asked: true };
		}
		const { wall } = placed;
		if (placed.kind === 'window_missing') {
			const box = windowOn(wall, at, NEW_WINDOW_CM, drawing);
			return { kind: 'window', box, gone: false, asked: true };
		}
		if (placed.kind !== 'balcony') {
			const box = doorBox(
				doorOn(wall, at, null, drawing),
				null,
				wall.side[0] === 'x' ? 'x' : 'z',
				drawing
			);
			return { kind: 'door', box, gone: false, asked: true };
		}
		const from =
			placed.balcony === null
				? withNewBalcony(draft.rooms, home, m.fit_room_balcony_name(), drawing)
				: { rooms: draft.rooms, home, balcony: placed.balcony };
		const { x1, y1, x2, y2 } = movedBalcony(from.rooms, from.home, from.balcony, wall, at, drawing)[
			from.balcony
		];
		return { kind: 'balcony', box: { x1, y1, x2, y2 }, gone: false, asked: true };
	}
	/** A yes: one change, undone like any other. With `adjust` it stays chosen, and nothing is taken away. */
	accept(placed: Placed, { at }: Suggestion, adjust: boolean): boolean {
		if (placed.kind === 'mirrored') return false;
		if ('index' in placed) {
			if (adjust) this.chosen = this.#idOf(placed);
			else this.remove(this.#idOf(placed));
			return true;
		}
		const to = { wall: placed.wall, at };
		let isDone = true;
		if (placed.kind === 'balcony' && placed.balcony !== null) {
			const thing = this.things.find(({ id }) => id === `room-${placed.balcony}`);
			if (!thing) return false;
			this.#put(thing, to.wall, at, `suggested ${thing.id}`);
			this.chosen = thing.id;
		} else {
			const kinds = { window_missing: 'window', door_missing: 'door', balcony: 'balcony' } as const;
			isDone = this.add(kinds[placed.kind], to);
		}
		if (!adjust) this.chosen = null;
		return isDone;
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
		const [thing, draft, drawing] = [this.thing, this.#draft, this.drawing];
		if (!thing || !draft || !drawing) return true;
		const key = `width ${thing.id}`;
		const wall = thing.left ? null : wallAt(this.#wallsFor(thing), thing.at, drawing);
		if (thing.kind === 'door') {
			const cm = parseDoorWidth(typed);
			if (cm === undefined) return false;
			const at = wall ? doorOn(wall, thing.at, cm, drawing) : thing.at;
			const doors = draft.doors.map((one) => (one.id === thing.id ? { ...one, cm, at } : one));
			this.#change(key, { ...draft, doors });
		} else {
			const cm = lengthInCm(typed, 'cm');
			if (cm === null || cm < WINDOW_CM.min || cm > WINDOW_CM.max) return false;
			const windows = draft.windows.map((one) =>
				one.id === thing.id
					? { ...one, cm, line: wall ? windowOn(wall, thing.at, cm, drawing) : one.line }
					: one
			);
			this.#change(key, { ...draft, windows });
		}
		return true;
	}
}
