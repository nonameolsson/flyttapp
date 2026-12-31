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
export type Sketch = { id: string; x: number; y: number; w: number; d: number; turn: number }[];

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
	found = $state.raw<Furnished | null>(null);
	space = $state.raw<Space | null>(null);
	/** The suggestion that is on the drawing, and what a member has moved in it. */
	shown = $state<number | null>(null);
	places = $state<Places | null>(null);
	/** Where everything stood before a suggestion was used. */
	before = $state.raw<Places | null>(null);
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
	readonly sketches = $derived.by((): Sketch[] => {
		const { home, drawingCm, ratio, furniture } = this.#from;
		const [floor, cm, shape] = [home()?.floors[this.room], drawingCm(), ratio()];
		if (!floor || !cm || !shape) return [];
		return this.suggestions.map(({ places }) =>
			furniture()
				// Rugs first, so that they lie under the rest.
				.toSorted((a, b) => Number(isRug(b)) - Number(isRug(a)))
				.flatMap(({ id, width_cm: w, depth_cm: d }) =>
					id in places
						? [
								{
									id,
									x: places[id].x * cm - floor.x1 * 100,
									y: (places[id].y * cm) / shape - floor.z1 * 100,
									w,
									d,
									turn: places[id].turn
								}
							]
						: []
				)
		);
	});

	start(room: number | null) {
		const largest = this.rooms.toSorted((a, b) => this.#area(b.i) - this.#area(a.i));
		const most = largest.toSorted((a, b) => this.#count(b.i) - this.#count(a.i))[0];
		const wanted = this.rooms.find(({ i }) => i === room) ?? most;
		if (!wanted) return;
		this.open = true;
		this.before = null;
		this.choose(wanted.i);
	}

	#area(i: number) {
		const { x1, x2, y1, y2 } = this.#from.rooms()[i];
		return (x2 - x1) * (y2 - y1);
	}
	#count(i: number) {
		return Object.values(this.#at).filter((at) => at === i).length;
	}

	choose(room: number) {
		this.room = room;
		this.aside = [];
		this.picked = this.choices.here.map(({ piece }) => piece.id);
		this.back();
	}

	tick(id: string, on: boolean) {
		this.picked = on ? [...this.picked, id] : this.picked.filter((one) => one !== id);
		if (on) this.aside = this.aside.filter((one) => one !== id);
	}

	/** Back to choosing room and pieces; the drawing shows what the household has. */
	back() {
		this.#run += 1;
		this.busy = false;
		this.found = null;
		this.shown = null;
		this.places = null;
	}

	close() {
		this.back();
		this.open = false;
	}

	async search() {
		const { home, rooms, drawingCm, ratio, furniture, placed } = this.#from;
		const [model, cm, shape] = [home(), drawingCm(), ratio()];
		if (!model || !cm || !shape || this.picked.length === 0 || this.tooMany) return;
		this.back();
		this.busy = true;
		const run = this.#run;
		const input = {
			home: model,
			rooms: rooms(),
			room: this.room,
			drawingCm: cm,
			ratio: shape,
			units: this.#units,
			staying: placed().filter(
				({ piece: { id } }) => !this.picked.includes(id) && !this.aside.includes(id)
			)
		};
		const pieces = furniture().filter(({ id }) => this.picked.includes(id));
		this.space = spaceOf(input);
		const found = await inTurns(
			furnish(pieces, this.space, onPlan(input)),
			() => this.#run !== run
		);
		if (!found) return;
		this.busy = false;
		this.found = found;
		if (this.suggestions.length > 0) this.show(0);
	}

	show(i: number) {
		this.shown = i;
		this.places = {
			...this.suggestions[i].places,
			...Object.fromEntries(this.aside.map((id) => [id, null]))
		};
	}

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
			Object.keys(places).map((id) => [
				id,
				placed.find(({ piece }) => piece.id === id)?.place ?? null
			])
		);
		this.close();
		return places;
	}
}

const isRug = ({ name }: Furniture) => shapeOf(name)[0] === 'rug';
