import {
	doorKey,
	roomAt,
	type Furniture,
	type Place,
	type PlanDoor,
	type Point,
	type Room
} from '#lib/furniture.ts';
import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { heightOf, inRoom, isRug, type HomeModel } from '#lib/plan-model.ts';
import { carry, leastSide, likelyFront, wayTo } from '#lib/plan-way.ts';

type From = {
	/** The doors as AI read them. */
	doors: () => Point[];
	/** What the household has said about them. */
	saved: () => PlanDoor[];
	home: () => HomeModel | null;
	rooms: () => Room[];
	drawingCm: () => number | null;
	ratio: () => number | null;
	chosen: () => { piece: Furniture; place: Place } | null;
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

	constructor(from: From) {
		this.#from = from;
	}

	/** A slow phone takes a moment to work the answer out, and first shows the button as pressed. */
	ask(asked: boolean) {
		this.asked = asked;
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

	/** The room the chosen piece stands in. */
	readonly #goal = $derived.by(() => (this.moving ? this.#last : (this.#last = this.#standsIn())));
	#last = -1;
	#standsIn(): number {
		const [home, chosen, cm, ratio] = [
			this.#from.home(),
			this.#from.chosen(),
			this.#from.drawingCm(),
			this.#from.ratio()
		];
		if (!home || !chosen || !cm || !ratio) return -1;
		const rooms = this.#from.rooms();
		const area = roomAt(chosen.place, rooms);
		if (area) return rooms.indexOf(area);
		return rooms.findIndex((_, i) => inRoom(chosen.place, i, rooms, home.extras, cm, ratio));
	}
	/** The piece's measurements as text, so that moving it within a room works nothing out again. */
	readonly #size = $derived.by(() => {
		const piece = this.#from.chosen()?.piece;
		if (!piece) return '';
		const { name, width_cm, depth_cm, height_cm = null, in_parts = false } = piece;
		return JSON.stringify({ name, width_cm, depth_cm, height_cm, in_parts });
	});

	readonly answer = $derived.by(() => {
		if (!this.on || !this.#size) return null;
		const piece = JSON.parse(this.#size) as Omit<Furniture, 'id'>;
		const none = (why: NoAnswer) => ({ why, piece, way: null, carried: null });
		const home = this.#from.home();
		if (piece.in_parts) return none('parts');
		if (isRug(piece.name)) return none('rug');
		if (!home || home.passages.length === 0) return none('doors');
		if (this.#goal < 0) return none('room');
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- made anew each time
		const widths = new Map(
			this.doors.flatMap(({ width_cm }, i) => (width_cm ? [[i, width_cm] as const] : []))
		);
		const way = wayTo(home, this.#goal, this.front.door, widths, leastSide(piece));
		if (!way) return none('way');
		const carried = carry(way, piece);
		return {
			why: null,
			piece,
			way,
			carried,
			/** What the answer rests on that nobody has measured. */
			guessedHeight: carried.byHeight && piece.height_cm == null ? heightOf(piece) : null
		};
	});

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
			points: way.points.map(share),
			doors: way.doors.map((door) => share(door.at)),
			marks: [
				...(narrowest
					? [
							{
								at: share(narrowest.at),
								text: m.way_mark_cm({ cm: narrowest.cm }),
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

	/** The doors to choose the front one from: those that lead out of the home first. */
	readonly choices = $derived.by(() =>
		(this.#from.home()?.passages ?? []).toSorted(
			(a, b) => Number(b.rooms.includes(null)) - Number(a.rooms.includes(null))
		)
	);
}
