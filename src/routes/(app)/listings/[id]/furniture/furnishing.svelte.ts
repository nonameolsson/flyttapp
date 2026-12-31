import { armAt, cornerPath, isCornerSofa } from '#lib/corner-sofa.ts';
import {
	furnish,
	inTurns,
	MAX_PIECES,
	onPlan,
	spaceOf,
	type Furnished,
	type Space
} from '#lib/furnish-room.ts';
import { roomAt, type Furniture, type Place, type Room } from '#lib/furniture.ts';
import type { KeptLayout } from '#lib/kept-layout.ts';
import type { Kitchen } from '#lib/plan-materials.ts';
import { isOutside, isWetRoom, kitchenUnits, shapeOf, type HomeModel } from '#lib/plan-model.ts';

type Placed = { piece: Furniture; place: Place };

type From = {
	home: () => HomeModel | null;
	rooms: () => Room[];
	kitchen: () => Kitchen | null;
	drawingCm: () => number | null;
	ratio: () => number | null;
	furniture: () => Furniture[];
	/** Where the household has its furniture, whatever is being suggested. */
	placed: () => Placed[];
};

type Places = Record<string, Place | null>;
/** A suggestion as it is drawn small: the pieces in cm from the room's corner. */
export type Sketch = {
	id: string;
	x: number;
	y: number;
	w: number;
	d: number;
	turn: number;
	/** The outline of a corner sofa, from its upper left corner. */
	path: string | null;
}[];
/** Everything about the suggestions, to put back after they were closed. */
type Closed = Pick<Furnishing, 'room' | 'picked' | 'aside' | 'found' | 'space' | 'shown'> & {
	all: Places[];
};
/** The page says that it is working only when it takes longer than this, so nothing flashes by. */
const SLOW_MS = 300;

/**
 * Suggestions for a room on the furniture page (spec 7.21): which room and pieces, what was
 * found, and which one is looked at. Nothing is moved until a suggestion is used.
 */
export class Furnishing {
	readonly #from: From;
	open = $state(false);
	room = $state(0);
	/** The pieces that are to be placed. */
	picked = $state<string[]>([]);
	/** Pieces that stood in the way: they are taken off the drawing if a suggestion is used. */
	aside = $state<string[]>([]);
	busy = $state(false);
	/** It has taken long enough to say so. */
	slow = $state(false);
	/** Something went wrong while looking. */
	failed = $state(false);
	found = $state.raw<Furnished | null>(null);
	space = $state.raw<Space | null>(null);
	/** Every suggestion with what a member has moved in it, so that one can look at another and back. */
	#all = $state<Places[]>([]);
	/** The suggestion that is on the drawing, and what a member has moved in it. */
	shown = $state<number | null>(null);
	readonly places = $derived(this.shown === null ? null : this.#all[this.shown]);
	/** Where everything stood before a suggestion was used, and where that put it. */
	before = $state.raw<Record<string, { stood: Place | null; put: Place | null }> | null>(null);
	/** The ticks of the rooms that were looked at, while the tool is open. */
	#ticks: Record<number, string[]> = {};
	/** What was looked at when the suggestions were closed, if a member had changed any. */
	closed = $state.raw<Closed | null>(null);
	/** Counts the searches, so that one that is no longer wanted stops. */
	#run = 0;

	constructor(from: From) {
		this.#from = from;
	}

	readonly rooms = $derived.by(() =>
		this.#from.rooms().flatMap(({ name }, i) => (isOutside(name) ? [] : [{ i, name }]))
	);
	/** The room that each piece on the drawing stands in, by its place in the list. */
	readonly #at = $derived.by((): Record<string, number | null> => {
		const rooms = this.#from.rooms();
		return Object.fromEntries(
			this.#from.placed().map(({ piece, place }) => {
				const room = roomAt(place, rooms);
				return [piece.id, room ? rooms.indexOf(room) : null];
			})
		);
	});
	/** The household's pieces: those in the room, and the rest with the room they stand in now. */
	readonly choices = $derived.by(() => {
		const all = this.#from.furniture().map((piece) => {
			const at = piece.id in this.#at ? this.#at[piece.id] : undefined;
			const where = at === undefined || at === null ? null : this.#from.rooms()[at].name;
			return { piece, here: at === this.room, where, placed: at !== undefined };
		});
		return { here: all.filter(({ here }) => here), others: all.filter(({ here }) => !here) };
	});
	readonly tooMany = $derived(this.picked.length > MAX_PIECES);
	readonly suggestions = $derived(
		this.found && 'suggestions' in this.found ? this.found.suggestions : []
	);
	readonly blocked = $derived(this.found && 'blocked' in this.found ? this.found.blocked : []);
	/** The app does not know where the kitchen's or the bathroom's own things stand. */
	readonly unknown = $derived.by(() => {
		const name = this.#from.rooms()[this.room]?.name ?? '';
		return isWetRoom(name) || (/kök|kitchen|pentry/i.test(name) && this.#units.length === 0);
	});
	readonly #units = $derived.by(() => {
		const { home, kitchen, drawingCm, ratio } = this.#from;
		const [model, cm, shape, units] = [home(), drawingCm(), ratio(), kitchen()?.units ?? []];
		if (!model || !cm || !shape) return [];
		return kitchenUnits(units, model, cm, shape).filter(({ room }) => room === this.room);
	});
	/** What stays in the room though it could have been moved. */
	readonly staying = $derived(
		this.choices.here
			.map(({ piece }) => piece)
			.filter(({ id }) => !this.picked.includes(id) && !this.aside.includes(id))
	);
	readonly hasCornerSofa = $derived.by(() =>
		this.#from.furniture().some((piece) => this.picked.includes(piece.id) && isCornerSofa(piece))
	);
	readonly sketches = $derived.by((): Sketch[] => {
		const { home, drawingCm, ratio, furniture } = this.#from;
		const [floor, cm, shape] = [home()?.floors[this.room], drawingCm(), ratio()];
		if (!floor || !cm || !shape) return [];
		return this.#all.map((places, i) =>
			furniture()
				// Rugs first, so that they lie under the rest.
				.toSorted((a, b) => Number(isRug(b)) - Number(isRug(a)))
				.flatMap((piece) => {
					const { id, width_cm: w, depth_cm: d } = piece;
					const place = places[id];
					if (!place) return [];
					const x = place.x * cm - floor.x1 * 100;
					const y = (place.y * cm) / shape - floor.z1 * 100;
					// A member may have moved it, also out of the room.
					const isHere = id in this.suggestions[i].places || this.#isIn(x, y);
					const arm = armAt(piece, place, this.#from.rooms()[this.room], cm, shape);
					const path = isCornerSofa(piece) ? cornerPath(piece, arm) : null;
					return isHere ? [{ id, x, y, w, d, turn: place.turn, path }] : [];
				})
		);
	});
	#isIn(x: number, y: number) {
		return !!this.space && x > 0 && y > 0 && x < this.space.width && y < this.space.depth;
	}
	/** What stays in the room, in a suggestion where a member may have moved some of it. */
	staysIn(i: number) {
		return this.space?.fixed.filter(({ id }) => !(id in this.#all[i])) ?? [];
	}
	/** A member has changed it, so what was said about it may no longer hold. */
	isChanged(i: number) {
		const { places } = this.suggestions[i];
		return Object.entries(this.#all[i]).some(([id, place]) =>
			id in places ? !isSame(place, places[id]) : place !== null || !this.aside.includes(id)
		);
	}
	/** The pieces that using a suggestion takes off the drawing. */
	readonly leaving = $derived.by(() =>
		this.#from.furniture().filter(({ id }) => this.aside.includes(id))
	);

	start(room: number | null) {
		const largest = this.rooms.toSorted((a, b) => this.#area(b.i) - this.#area(a.i));
		const most = largest.toSorted((a, b) => this.#count(b.i) - this.#count(a.i))[0];
		const wanted = this.rooms.find(({ i }) => i === room) ?? most;
		if (!wanted) return;
		this.open = true;
		this.closed = null;
		this.#ticks = {};
		this.#go(wanted.i);
	}

	#area(i: number) {
		const { x1, x2, y1, y2 } = this.#from.rooms()[i];
		return (x2 - x1) * (y2 - y1);
	}
	#count(i: number) {
		return Object.values(this.#at).filter((at) => at === i).length;
	}

	choose(room: number) {
		this.#ticks[this.room] = this.picked;
		this.#go(room);
	}
	#go(room: number) {
		this.room = room;
		this.aside = [];
		this.picked = this.#ticks[room] ?? this.choices.here.map(({ piece }) => piece.id);
		this.back();
	}

	tick(id: string, on: boolean) {
		this.picked = on ? [...this.picked, id] : this.picked.filter((one) => one !== id);
		if (on) this.aside = this.aside.filter((one) => one !== id);
	}

	/** Back to choosing room and pieces; the drawing shows what the household has. */
	back() {
		this.#run += 1;
		this.busy = this.slow = this.failed = false;
		this.found = null;
		this.shown = null;
		this.#all = [];
	}

	close() {
		this.back();
		this.open = false;
	}

	/** As `back` and `close`, but what a member has changed can be had again. */
	leave(how: 'back' | 'close') {
		const { room, picked, aside, found, space, shown } = this;
		const isWorked = this.suggestions.some((_, i) => this.isChanged(i));
		const closed = { room, picked, aside, found, space, shown, all: this.#all };
		this[how]();
		this.closed = isWorked ? closed : null;
	}
	reopen() {
		if (!this.closed) return;
		const { all, ...rest } = this.closed;
		this.back();
		Object.assign(this, rest);
		this.#all = all;
		this.open = true;
		this.closed = null;
	}

	/** What a reload would lose; null when the tool is not used. */
	kept(rooms: string): KeptLayout | null {
		if (!this.open) return null;
		return {
			rooms,
			room: this.room,
			ticks: { ...this.#ticks, [this.room]: this.picked },
			aside: this.aside,
			all: this.shown === null ? null : this.#all,
			shown: this.shown
		};
	}
	/** Opens the tool as it was, and works out the same suggestions again. */
	async resume({ room, ticks, aside, all, shown }: KeptLayout) {
		if (!this.rooms.some(({ i }) => i === room)) return;
		const isKnown = (id: string) => this.#from.furniture().some((piece) => piece.id === id);
		this.open = true;
		this.#ticks = Object.fromEntries(
			Object.entries(ticks).map(([at, ids]) => [at, ids.filter(isKnown)])
		);
		this.#go(room);
		this.aside = aside.filter(isKnown);
		if (!all || shown === null) return;
		await this.search();
		const isSame =
			this.suggestions.length === all.length &&
			all.every((places) => Object.keys(places).every(isKnown));
		// Furniture was changed since, so these are other suggestions.
		if (!isSame || shown >= all.length) return;
		this.#all = all;
		this.show(shown);
	}

	/** A suggestion as it was before a member changed it. */
	reset(i: number) {
		this.#all[i] = { ...this.suggestions[i].places, ...this.#away() };
	}
	#away = () => Object.fromEntries(this.aside.map((id) => [id, null]));

	async search() {
		const { home, rooms, drawingCm, ratio, furniture, placed } = this.#from;
		const [model, cm, shape] = [home(), drawingCm(), ratio()];
		if (this.picked.length === 0 || this.tooMany) return;
		this.back();
		this.closed = null;
		if (!model || !cm || !shape) {
			this.failed = true;
			return;
		}
		this.busy = true;
		const run = this.#run;
		const timer = setTimeout(() => {
			if (this.#run === run) this.slow = true;
		}, SLOW_MS);
		const input = {
			home: model,
			rooms: rooms(),
			room: this.room,
			drawingCm: cm,
			ratio: shape,
			units: this.#units,
			unknown: this.unknown,
			staying: placed().filter(
				({ piece: { id } }) => !this.picked.includes(id) && !this.aside.includes(id)
			)
		};
		const pieces = furniture().filter(({ id }) => this.picked.includes(id));
		try {
			this.space = spaceOf(input);
			const found = await inTurns(
				furnish(pieces, this.space, onPlan(input)),
				() => this.#run !== run
			);
			if (!found) return;
			this.found = found;
		} catch (error) {
			console.error('Suggesting layouts failed', error);
			if (this.#run === run) this.failed = true;
			return;
		} finally {
			clearTimeout(timer);
			if (this.#run === run) this.busy = this.slow = false;
		}
		this.#all = this.suggestions.map(({ places }) => ({ ...places, ...this.#away() }));
		if (this.suggestions.length > 0) this.show(0);
	}

	show(i: number) {
		this.shown = i;
	}

	/** Moves a piece in the suggestion that is looked at; false when none is. */
	put(id: string, place: Place | null): boolean {
		if (this.shown === null) return false;
		this.#all[this.shown][id] = place;
		return true;
	}

	/** Also what was to stay where it stands. */
	withAll() {
		this.picked = [...this.picked, ...this.staying.map(({ id }) => id)];
		return this.search();
	}

	/** Nothing would be left to place without what is in the way. */
	readonly isAllBlocked = $derived(
		this.picked.every((id) => this.blocked.some((one) => one.id === id))
	);

	/** Without what is in the way: it is left where it is not, or taken off the drawing. */
	without(ids: string[]) {
		const here = this.choices.here.map(({ piece }) => piece.id);
		this.picked = this.picked.filter((id) => !ids.includes(id));
		this.aside = [...this.aside, ...ids.filter((id) => here.includes(id))];
		if (this.picked.length > 0) return this.search();
		this.back();
	}

	/** What is to be saved, once a member uses the suggestion; what stood before is kept. */
	use(): Places {
		const places = { ...this.places };
		const placed = this.#from.placed();
		this.before = Object.fromEntries(
			Object.entries(places).map(([id, put]) => [
				id,
				{ stood: placed.find(({ piece }) => piece.id === id)?.place ?? null, put }
			])
		);
		this.close();
		return places;
	}

	/**
	 * Back to how it was before a suggestion was used: what is to be saved, and the names of the
	 * pieces that a member has moved since, which stay.
	 */
	undo(): { places: Places; kept: string[] } {
		const placed = this.#from.placed();
		const places: Places = {};
		const kept: string[] = [];
		for (const { id, name } of this.#from.furniture()) {
			const was = this.before?.[id];
			if (!was) continue;
			const now = placed.find(({ piece }) => piece.id === id)?.place ?? null;
			if (isSame(now, was.put)) places[id] = was.stood;
			else kept.push(name);
		}
		this.before = null;
		return { places, kept };
	}
}

/** The same spot, but for what is lost when it is saved. */
const isSame = (a: Place | null, b: Place | null) =>
	a === null || b === null
		? a === b
		: a.turn === b.turn && Math.abs(a.x - b.x) < 5e-4 && Math.abs(a.y - b.y) < 5e-4;

const isRug = ({ name }: Furniture) => shapeOf(name)[0] === 'rug';
