import {
	doorKey,
	roomAt,
	type Furniture,
	type Place,
	type PlanDoor,
	type Point,
	type Room
} from '#lib/furniture.ts';
import { SvelteMap } from 'svelte/reactivity';
import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { heightOf, inRoom, isRug, type HomeModel } from '#lib/plan-model.ts';
import {
	carry,
	comesIn,
	leastSide,
	likelyFront,
	lineTo,
	wayTo,
	type Carried,
	type Narrow
} from '#lib/plan-way.ts';

type Placed = { piece: Furniture; place: Place };
type From = {
	/** The doors as AI read them. */
	doors: () => Point[];
	/** What the household has said about them. */
	saved: () => PlanDoor[];
	home: () => HomeModel | null;
	rooms: () => Room[];
	drawingCm: () => number | null;
	ratio: () => number | null;
	chosen: () => Placed | null;
	/** All that is on the drawing. */
	pieces: () => Placed[];
};

/** The way as the drawing shows it, in shares of it. */
export type WayOn = {
	points: Point[];
	doors: Point[];
	/**
	 * The narrowest place, and where the piece stops when that is another. `door` is its place
	 * among the doors, and `stops` whether the piece looks unable to pass.
	 */
	marks: { at: Point; text: string; door: number | null; stops: boolean }[];
};

/** A width on the drawing: as it is when a member has measured it, else roughly. */
const widthOf = (place: Narrow) =>
	place.kind === 'door' && place.measured && place.wardrobe === null
		? m.way_cm({ cm: place.cm })
		: m.way_mark_cm({ cm: place.cm });

/** Why there is no answer: said to the member instead of one. */
export type NoAnswer = 'parts' | 'rug' | 'doors' | 'room' | 'way';

/**
 * Whether the chosen piece looks able to be carried to where it stands (spec 7.21): what the
 * page shows, from the rooms, the doors and what the household has said about them.
 */
export class WayIn {
	#from: From;
	/** The question is asked; `on` follows once the button has been seen to answer. */
	asked = $state(false);
	on = $state(false);
	/** The piece is being dragged: its new room counts when it is let go of. */
	moving = $state(false);
	/** Widths and a front door that are not saved yet count at once. */
	readonly changes = new Optimistic<PlanDoor[]>();
	/** The same for heights, by the piece's id. */
	readonly heights = new Optimistic<number | null>();

	constructor(from: From) {
		this.#from = from;
	}

	/** The answer is to be scrolled to, and with `focus` the keyboard's place goes there too. */
	wanted = $state.raw<{ focus: boolean } | null>(null);

	/** A slow phone takes a moment to work the answer out, and first shows the button as pressed. */
	ask(asked: boolean, focus = false) {
		this.asked = asked;
		this.wanted = asked ? { focus } : null;
		if (asked) this.checking = true;
		if (!asked) this.on = false;
		else requestAnimationFrame(() => setTimeout(() => (this.on = this.asked)));
	}

	readonly #said = $derived.by(() => this.changes.over('doors', this.#from.saved()));
	/** The doors with their measured widths, for the 3D view too. */
	readonly doors = $derived.by(() =>
		this.#from.doors().map((at) => {
			const said = this.#said.find((door) => doorKey(door) === doorKey(at));
			return { ...at, width_cm: said?.width_cm ?? null, is_front: said?.is_front ?? false };
		})
	);
	/** The front door's place in the list, and whether a member chose it. */
	readonly front = $derived.by(() => {
		const home = this.#from.home();
		const chosen = this.doors.findIndex((door) => door.is_front);
		if (home?.passages.some(({ door }) => door === chosen)) return { door: chosen, chosen: true };
		return { door: home && likelyFront(home), chosen: false };
	});

	/** Where a piece stands, by its room's place in the list; -1 in none. */
	#roomOf(place: Place): number {
		const [home, cm, ratio] = [this.#from.home(), this.#from.drawingCm(), this.#from.ratio()];
		if (!home || !cm || !ratio) return -1;
		const rooms = this.#from.rooms();
		const area = roomAt(place, rooms);
		if (area) return rooms.indexOf(area);
		return rooms.findIndex((_, i) => inRoom(place, i, rooms, home.extras, cm, ratio));
	}
	/** The room the chosen piece stands in. */
	readonly #goal = $derived.by(() => (this.moving ? this.#last : (this.#last = this.#standsIn())));
	#last = -1;
	#standsIn(): number {
		const chosen = this.#from.chosen();
		return chosen ? this.#roomOf(chosen.place) : -1;
	}
	/** A piece's measurements as text, so that moving it within a room works nothing out again. */
	#sizeOf({ id, name, width_cm, depth_cm, height_cm = null, in_parts = false }: Furniture) {
		const height = this.heights.over(id, height_cm);
		return JSON.stringify({ id, name, width_cm, depth_cm, height_cm: height, in_parts });
	}
	readonly #size = $derived.by(() => {
		const piece = this.#from.chosen()?.piece;
		return piece ? this.#sizeOf(piece) : '';
	});

	#work(size: string, goal: number) {
		const piece = JSON.parse(size) as Furniture;
		const guessedHeight = piece.height_cm == null ? heightOf(piece) : null;
		const none = (why: NoAnswer) => ({ why, piece, guessedHeight, way: null, carried: null });
		const home = this.#from.home();
		if (piece.in_parts) return none('parts');
		if (isRug(piece.name)) return none('rug');
		if (!home || home.passages.length === 0) return none('doors');
		if (goal < 0) return none('room');
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- made anew each time
		const widths = new Map(
			this.doors.flatMap(({ width_cm }, i) => (width_cm ? [[i, width_cm] as const] : []))
		);
		const way = wayTo(home, goal, this.front.door, widths, leastSide(piece));
		if (!way) return none('way');
		return { why: null, piece, guessedHeight, way, carried: carry(way, piece) };
	}

	readonly answer = $derived.by(() =>
		this.on && this.#size ? this.#work(this.#size, this.#goal) : null
	);

	/** Every piece on the drawing is worked out too, once one has been asked about. */
	checking = $state(false);
	readonly #found = new SvelteMap<string, { key: string; level: Carried['level'] | null }>();
	/** What an answer rests on besides the piece. */
	readonly #homeKey = $derived.by(() => {
		const home = this.#from.home();
		return home
			? JSON.stringify([home.floors, home.extras, home.passages, home.wardrobes, this.front.door])
			: '';
	});
	#keyOf({ piece, place }: Placed) {
		return `${this.#sizeOf(piece)} ${this.#roomOf(place)} ${this.#homeKey}`;
	}
	/** How each piece looks able to get in; nothing for one that is not worked out, or not checked. */
	readonly levels = $derived.by(
		() =>
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- made anew each time
			new Map(
				(this.checking ? this.#from.pieces() : []).flatMap((placed) => {
					const found = this.#found.get(placed.piece.id);
					return found?.level && (this.moving || found.key === this.#keyOf(placed))
						? [[placed.piece.id, found.level] as const]
						: [];
				})
			)
	);
	/** The next piece to work out, or null when all are. */
	readonly next = $derived.by((): Placed | null => {
		if (!this.checking || this.moving || !this.#homeKey) return null;
		return (
			this.#from
				.pieces()
				.find((placed) => this.#found.get(placed.piece.id)?.key !== this.#keyOf(placed)) ?? null
		);
	});
	check(placed: Placed) {
		const [size, room] = [this.#sizeOf(placed.piece), this.#roomOf(placed.place)];
		// The chosen one is worked out already.
		const isAnswered = this.answer !== null && size === this.#size && room === this.#goal;
		const { carried } = (isAnswered && this.answer) || this.#work(size, room);
		this.#found.set(placed.piece.id, {
			key: this.#keyOf(placed),
			level: carried?.level ?? null
		});
	}

	/** The way's line, which ends at the piece; it waits while the piece is dragged. */
	readonly #line = $derived.by(() =>
		this.moving ? this.#drawnLine : (this.#drawnLine = this.#walk())
	);
	#drawnLine: Point[] = [];
	#walk(): Point[] {
		const [cm, ratio, chosen] = [this.#from.drawingCm(), this.#from.ratio(), this.#from.chosen()];
		if (!this.answer?.way || !cm || !ratio || !chosen) return [];
		const { piece, place } = chosen;
		return lineTo(this.answer.way, {
			x: (place.x * cm) / 100,
			z: (place.y * cm) / ratio / 100,
			wide: piece.width_cm / 100,
			deep: piece.depth_cm / 100,
			turn: place.turn
		}).map(({ x, z }) => ({ x: (x * 100) / cm, y: (z * 100 * ratio) / cm }));
	}

	readonly drawn = $derived.by((): WayOn | null => {
		const [cm, ratio] = [this.#from.drawingCm(), this.#from.ratio()];
		if (!this.answer?.way || !cm || !ratio) return null;
		const { way, carried } = this.answer;
		const share = ({ x, z }: { x: number; z: number }): Point => ({
			x: (x * 100) / cm,
			y: (z * 100 * ratio) / cm
		});
		const { stop } = carried;
		const narrowest = stop?.kind === 'door' ? stop : way.narrowest;
		const doorOf = (id: number) => way.doors.findIndex(({ passage }) => passage.door === id);
		return {
			points: this.#line,
			doors: way.doors.map((door) => share(door.at)),
			marks: [
				...(narrowest
					? [
							{
								at: share(narrowest.at),
								text: widthOf(narrowest),
								door: narrowest.kind === 'door' ? doorOf(narrowest.door) : null,
								stops: stop?.kind === 'door'
							}
						]
					: []),
				...(stop?.kind === 'turn'
					? [{ at: share(stop.at), text: m.way_mark_turn(), door: null, stops: true }]
					: [])
			]
		};
	});

	readonly passages = $derived.by(() => this.#from.home()?.passages ?? []);
	/**
	 * The doors to choose the front one from: those that lead out of the home first, then to a
	 * balcony or patio. Doors between rooms only when there are no others, or when one was chosen.
	 */
	readonly choices = $derived.by(() => {
		const home = this.#from.home();
		if (!home) return [];
		const out = home.passages.filter((passage) => comesIn(home, passage));
		const chosen = home.passages.filter(
			(passage) => passage.door === this.front.door && !out.includes(passage)
		);
		return [...(out.length > 0 ? out : home.passages), ...(out.length > 0 ? chosen : [])].toSorted(
			(a, b) => Number(b.rooms.includes(null)) - Number(a.rooms.includes(null))
		);
	});
}
