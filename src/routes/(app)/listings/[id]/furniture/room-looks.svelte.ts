import { resolve } from '$app/paths';
import type { Room } from '#lib/furniture.ts';
import {
	looksOf,
	middleOf,
	NO_LOOK,
	NO_MATERIALS,
	withLooks,
	type Kitchen,
	type Look,
	type Materials,
	type MaterialsState
} from '#lib/plan-materials.ts';
import { isOutside, inRoom } from '#lib/plan-model.ts';

const BUSY_MS = 5_000;

/** What is being corrected: every room's look, in the rooms' order, and the kitchen. */
type Draft = { looks: Look[]; kitchen: Kitchen | null };

/**
 * What the home in 3D is made of (spec 7.21): AI's reading of the ad's photos, asked for when
 * 3D is first opened, and a member's corrections, which replace it. Shared by the 3D view and
 * what stands under it (`MaterialTools.svelte`).
 */
export class RoomLooks {
	#from;
	/** The answer to this page's own question to AI, over what was loaded. */
	#asked = $state.raw<MaterialsState | null>(null);
	#asking = false;
	#left = false;
	draft = $state<Draft | null>(null);
	/** Which room is being corrected. */
	room = $state(0);

	constructor(from: {
		listing: string;
		plan: string;
		rooms: () => Room[];
		loaded: () => MaterialsState;
		/** As a member corrected them; null while the AI's stand. */
		saved: () => Materials | null;
		ai: () => boolean;
		/** How many photos the ad has. */
		photos: () => number;
	}) {
		this.#from = from;
	}

	readonly read = $derived.by(() => this.#asked ?? this.#from.loaded());
	readonly corrected = $derived.by(() => this.#from.saved() !== null);
	readonly ai = $derived.by(() => this.#from.ai());
	readonly hasPhotos = $derived.by(() => this.#from.photos() > 0);
	readonly #known = $derived.by(() => (this.read.status === 'done' ? this.read.materials : null));
	readonly #materials = $derived.by(() => this.#from.saved() ?? this.#known ?? NO_MATERIALS);
	readonly #settled = $derived.by(() => looksOf(this.#from.rooms(), this.#materials));

	/** A new object for every change, which is what the 3D view is drawn again for. */
	readonly #drafted = $derived.by(() => $state.snapshot(this.draft));
	/** What the 3D view shows, corrections that are not saved yet included. */
	readonly looks = $derived.by(() => this.#drafted?.looks ?? this.#settled);
	readonly kitchen = $derived.by(() => (this.#drafted ?? this.#materials).kitchen);
	/** The rooms that can have a look, with their place in the list. */
	readonly choices = $derived.by(() =>
		this.#from.rooms().flatMap(({ name }, i) => (isOutside(name) ? [] : [{ i, name }]))
	);
	/** Indoor rooms that no photo showed. */
	readonly unseen = $derived.by(() =>
		this.choices.filter(({ i }) => !this.#settled[i].floor && !this.#settled[i].wall)
	);
	/** Every worktop that AI found, also when a member has taken them away. */
	readonly #units = $derived.by(() => {
		const own = this.#from.saved()?.kitchen?.units ?? [];
		return own.length > 0 ? own : (this.#known?.kitchen?.units ?? []);
	});

	get unsaved() {
		return this.draft !== null && this.sent !== JSON.stringify(this.#kept(this.#start()));
	}
	/** What the form sends. */
	get sent() {
		return this.draft ? JSON.stringify(this.#kept(this.draft)) : '';
	}
	#kept({ looks, kitchen }: Draft): Materials {
		return { rooms: withLooks(this.#from.rooms(), looks), kitchen };
	}
	#start(): Draft {
		const { kitchen } = this.#materials;
		return {
			looks: this.#settled.map(({ floor, wall }) => ({
				floor: floor && { ...floor },
				wall: wall && { ...wall }
			})),
			kitchen: kitchen && { ...kitchen, units: [...kitchen.units] }
		};
	}

	/** `at` is the room the member stands in. */
	correct(at: number | null) {
		const known = this.choices.some(({ i }) => i === at);
		this.room = known && at !== null ? at : (this.choices[0]?.i ?? 0);
		this.draft = this.#start();
	}
	set(look: Partial<Look>) {
		if (this.draft) Object.assign(this.draft.looks[this.room], look);
	}
	/** AI may have mixed up two rooms that are alike. */
	swapWith(other: number) {
		if (!this.draft) return;
		const { looks } = this.draft;
		[looks[this.room], looks[other]] = [looks[other] ?? NO_LOOK, looks[this.room] ?? NO_LOOK];
	}
	/** Whether the room that is being corrected has a worktop. */
	readonly hasKitchen = $derived.by(() => {
		const rooms = this.#from.rooms();
		const room = rooms[this.room];
		return (
			room !== undefined &&
			this.draft?.kitchen != null &&
			this.#units.some((unit) => inRoom({ ...middleOf(unit), turn: 0 }, room, rooms))
		);
	});
	get showsKitchen() {
		return (this.draft?.kitchen?.units.length ?? 0) > 0;
	}
	set showsKitchen(shown) {
		if (this.draft?.kitchen) this.draft.kitchen.units = shown ? [...this.#units] : [];
	}

	/** Once 3D is open: not when a member has already chosen, or there is nothing to look at. */
	open() {
		const { status } = this.read;
		if (this.ai && this.hasPhotos && !this.corrected && (status === 'none' || status === 'busy'))
			void this.ask();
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
			return (await response.json()) as MaterialsState;
		} catch {
			return null;
		}
	}
	close() {
		this.#left = true;
	}
}
