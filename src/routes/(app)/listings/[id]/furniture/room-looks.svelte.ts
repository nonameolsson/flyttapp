import { resolve } from '$app/paths';
import { roomAt, type Point, type Room } from '#lib/furniture.ts';
import {
	FIRST_COLOUR,
	looksOf,
	middleOf,
	NO_LOOK,
	type FloorKind,
	type Kitchen,
	type Look,
	type Materials,
	type MaterialsState,
	type RoomLook,
	type WallKind
} from '#lib/plan-materials.ts';
import { isOutside, isWetRoom } from '#lib/plan-model.ts';

const BUSY_MS = 5_000;

/**
 * What is changed and not saved. Each look is known by a point in its room, so it stays with
 * the room when the rooms on the plan are corrected meanwhile.
 */
type Draft = {
	rooms: RoomLook[];
	kitchen: Kitchen | null;
	/** Begun again from AI's reading, without what the household had saved. */
	fresh: boolean;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clean = ({ floor, wall }: Look): Look => ({ floor, wall });

/**
 * What the home in 3D is made of (spec 7.21): AI's reading of the ad's photos, asked for when
 * 3D is first opened, and over it the rooms that a member has corrected. Shared by the 3D view
 * and what stands under it (`MaterialTools.svelte`).
 */
export class RoomLooks {
	#from;
	/** The answer to this page's own question to AI, over what was loaded. */
	#asked = $state.raw<MaterialsState | null>(null);
	#asking = false;
	#left = false;
	draft = $state.raw<Draft | null>(null);
	/** A point in the room that is being corrected. */
	#at = $state.raw<Point | null>(null);
	/** The correction goes on after another view, so the keyboard's place goes to it. */
	resumed = false;
	/** The last colour of each surface, for one that is set to unknown and back. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#colours = new Map<string, string>();

	constructor(from: {
		listing: string;
		plan: string;
		/** The server's answer is as on the landlord's drawing, which may be shown mirrored. */
		turn: (answer: MaterialsState) => MaterialsState;
		rooms: () => Room[];
		loaded: () => MaterialsState;
		/** The rooms and the kitchen that the household has corrected; null when none. */
		saved: () => Materials | null;
		ai: () => boolean;
		/** How many photos the ad has. */
		photos: () => number;
	}) {
		this.#from = from;
	}

	readonly read = $derived.by(() => this.#asked ?? this.#from.loaded());
	readonly ai = $derived.by(() => this.#from.ai());
	readonly hasPhotos = $derived.by(() => this.#from.photos() > 0);
	readonly #known = $derived.by(() => (this.read.status === 'done' ? this.read.materials : null));
	readonly #saved = $derived.by(() => this.#from.saved());
	/** What counts without the draft: the household's rooms first, then the AI's. */
	readonly #base = $derived.by(() => {
		const own = this.draft?.fresh ? null : this.#saved;
		return {
			looks: this.#over(own?.rooms ?? [], this.#known?.rooms ?? []),
			kitchen: own?.kitchen ?? this.#known?.kitchen ?? null
		};
	});
	/** The first that is in a room counts. */
	#over(...layers: RoomLook[][]) {
		return looksOf(this.#from.rooms(), { rooms: layers.flat(), kitchen: null });
	}

	/** What the 3D view shows, corrections that are not saved yet included. */
	readonly looks = $derived.by(() => {
		const { draft } = this;
		if (!draft) return this.#base.looks;
		const own = draft.fresh ? [] : (this.#saved?.rooms ?? []);
		return this.#over(draft.rooms, own, this.#known?.rooms ?? []);
	});
	readonly kitchen = $derived.by(() => this.draft?.kitchen ?? this.#base.kitchen);

	/** The rooms that can have a look, with their place in the list. */
	readonly choices = $derived.by(() =>
		this.#from.rooms().flatMap(({ name }, i) => (isOutside(name) ? [] : [{ i, name }]))
	);
	/** Which room is being corrected. */
	readonly room = $derived.by(() => {
		const rooms = this.#from.rooms();
		const found = this.#at && roomAt(this.#at, rooms);
		const i = found ? rooms.indexOf(found) : -1;
		return this.choices.some((choice) => choice.i === i) ? i : (this.choices[0]?.i ?? 0);
	});
	readonly look = $derived.by(() => this.looks[this.room] ?? NO_LOOK);

	/** Whose word each room's look is: what the household has corrected, AI has read, or neither. */
	readonly sources = $derived.by(() => {
		const rooms = this.#from.rooms();
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const own = new Set((this.#saved?.rooms ?? []).map((look) => roomAt(look, rooms)));
		const corrected = this.choices.filter(({ i }) => own.has(rooms[i]));
		const rest = this.choices.filter(({ i }) => !own.has(rooms[i]));
		const has = (i: number) => this.#base.looks[i] ?? NO_LOOK;
		return {
			corrected,
			read: rest.filter(({ i }) => has(i).floor || has(i).wall),
			noFloor: rest.filter(({ i }) => !has(i).floor && has(i).wall),
			noWalls: rest.filter(({ i }) => has(i).floor && !has(i).wall),
			unseen: rest.filter(({ i }) => !has(i).floor && !has(i).wall),
			kitchen: this.#saved?.kitchen
				? ('corrected' as const)
				: this.#known?.kitchen
					? this.#known.kitchen.units.length > 0
						? ('read' as const)
						: ('not drawn' as const)
					: null
		};
	});
	readonly corrected = $derived.by(
		() => this.sources.corrected.length > 0 || this.sources.kitchen === 'corrected'
	);

	/** What the form sends: only what differs from what counts already. */
	readonly #changes = $derived.by((): Materials | null => {
		const { draft } = this;
		if (!draft) return null;
		const rooms = this.#from.rooms();
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const done = new Set<Room>();
		const changed = draft.rooms.flatMap((look) => {
			const room = roomAt(look, rooms);
			if (!room || done.has(room)) return [];
			done.add(room);
			return same(clean(look), clean(this.#base.looks[rooms.indexOf(room)])) ? [] : [look];
		});
		const kitchen = same(draft.kitchen, this.#base.kitchen) ? null : draft.kitchen;
		return { rooms: changed, kitchen };
	});
	readonly unsaved = $derived.by(() => {
		const { draft } = this;
		if (!draft || !this.#changes) return false;
		return (
			this.#changes.rooms.length > 0 ||
			this.#changes.kitchen !== null ||
			(draft.fresh && this.corrected)
		);
	});
	readonly sent = $derived.by(() => JSON.stringify(this.#changes));

	/** `at` is the room the member stands in. */
	correct(at: number | null) {
		this.#colours.clear();
		this.draft = { rooms: [], kitchen: null, fresh: false };
		if (at !== null) this.go(at);
	}
	/** To another room; one that has no look of its own, as a balcony, is not gone to. */
	go(to: number) {
		if (this.choices.some(({ i }) => i === to)) this.#at = middleOf(this.#from.rooms()[to]);
	}
	stop() {
		this.draft = null;
	}
	#put(changed: { to: number; look: Look }[]) {
		if (!this.draft) return;
		const rooms = this.#from.rooms();
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const to = new Set(changed.map((one) => rooms[one.to]));
		const others = this.draft.rooms.filter((look) => {
			const room = roomAt(look, rooms);
			return !room || !to.has(room);
		});
		const next = changed.map((one) => ({ ...middleOf(rooms[one.to]), ...clean(one.look) }));
		this.draft = { ...this.draft, rooms: [...next, ...others] };
	}
	/** The colour stays when the material changes, unless it was only the old one's usual. */
	#colourFor<Kind extends string>(
		surface: 'floor' | 'wall',
		now: { kind: Kind; colour: string } | null,
		kind: Kind,
		first: Record<Kind, string>
	) {
		const key = `${surface} ${this.room}`;
		if (now && now.colour !== first[now.kind]) return now.colour;
		return (!now && this.#colours.get(key)) || first[kind];
	}
	setFloor(kind: FloorKind | null, colour?: string) {
		const { floor } = this.look;
		if (floor && !kind) this.#colours.set(`floor ${this.room}`, floor.colour);
		const next = kind && {
			kind,
			colour: colour ?? this.#colourFor('floor', floor, kind, FIRST_COLOUR.floor)
		};
		this.#put([{ to: this.room, look: { ...this.look, floor: next } }]);
	}
	setWall(kind: WallKind | null, colour?: string) {
		const { wall } = this.look;
		if (wall && !kind) this.#colours.set(`wall ${this.room}`, wall.colour);
		const next = kind && {
			kind,
			colour: colour ?? this.#colourFor('wall', wall, kind, FIRST_COLOUR.wall)
		};
		this.#put([{ to: this.room, look: { ...this.look, wall: next } }]);
	}
	/** The other rooms that this one's floor or walls can be used in: not bathrooms. */
	readonly alike = $derived.by(() => {
		const rooms = this.#from.rooms();
		if (!rooms[this.room] || isWetRoom(rooms[this.room].name)) return [];
		return this.choices.filter(({ i, name }) => i !== this.room && !isWetRoom(name));
	});
	readonly hasWet = $derived.by(() => this.choices.some(({ name }) => isWetRoom(name)));
	everywhere(surface: 'floor' | 'wall') {
		const value = this.look[surface];
		this.#put(this.alike.map(({ i }) => ({ to: i, look: { ...this.looks[i], [surface]: value } })));
	}
	/** AI may have mixed up two rooms that are alike. */
	swapWith(other: number) {
		this.#put([
			{ to: this.room, look: this.looks[other] },
			{ to: other, look: this.look }
		]);
	}
	/** Back to what AI read, everywhere; not saved until the member saves. */
	useReading() {
		this.draft = { rooms: [], kitchen: null, fresh: true };
	}

	/** Every worktop that was found, also when a member has taken them away. */
	readonly #units = $derived.by(() => {
		const own = this.#saved?.kitchen?.units ?? [];
		return own.length > 0 ? own : (this.#known?.kitchen?.units ?? []);
	});
	/** Whether the room that is being corrected has a worktop. */
	readonly hasKitchen = $derived.by(() => {
		const rooms = this.#from.rooms();
		return (
			this.kitchen !== null &&
			this.#units.some((unit) => roomAt(middleOf(unit), rooms) === rooms[this.room])
		);
	});
	readonly showsKitchen = $derived.by(() => (this.kitchen?.units.length ?? 0) > 0);
	setKitchen(change: Partial<Kitchen>) {
		if (this.draft && this.kitchen) {
			this.draft = { ...this.draft, kitchen: { ...this.kitchen, ...change } };
		}
	}
	showKitchen(shown: boolean) {
		this.setKitchen({ units: shown ? this.#units : [] });
	}

	/** Once 3D is open: not when there is nothing to look at. */
	open() {
		const { status } = this.read;
		if (this.ai && this.hasPhotos && (status === 'none' || status === 'busy')) void this.ask();
	}
	/** `tries` is how often to look again while someone else's page asks. */
	async ask(tries = 20) {
		if (this.#asking) return;
		this.#asking = true;
		this.#asked = { status: 'busy' };
		let answer: MaterialsState | null = null;
		for (let i = 0; i <= tries && !this.#left; i++) {
			answer = await this.#question();
			if (answer?.status !== 'busy') break;
			await new Promise((done) => setTimeout(done, BUSY_MS));
		}
		this.#asking = false;
		if (this.#left) return;
		this.#asked = answer && answer.status !== 'busy' ? answer : { status: 'failed', again: true };
	}
	async #question(): Promise<MaterialsState | null> {
		const { listing: id, plan } = this.#from;
		try {
			const response = await fetch(resolve('/(app)/listings/[id]/furniture/materials', { id }), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ plan })
			});
			if (!response.ok || response.redirected) return null;
			return this.#from.turn((await response.json()) as MaterialsState);
		} catch {
			return null;
		}
	}
	close() {
		this.#left = true;
	}
}
