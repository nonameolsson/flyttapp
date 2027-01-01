import { resolve } from '$app/paths';
import { isPlaceKnown, type HomeView } from '#lib/outside.ts';
import { m } from '#lib/paraglide/messages.js';
import type { OutsideAnswer } from '#lib/server/outside.ts';

type From = {
	listing: () => {
		id: string;
		address: string | null;
		lat: number | null;
		lng: number | null;
		floor: number | null;
		type: string;
	};
	north: () => { at: number; by: 'member' | 'drawing' | 'balcony' } | null;
	/** The home is looked at in 3D. */
	shown: () => boolean;
};

const floorText = (floor: number) =>
	floor === 0 ? m.view_ground() : floor === 1 ? m.view_up_one() : m.view_up({ count: floor });

/**
 * What is really outside the home's windows in 3D (spec 7.21). Shown only when the house, the
 * floor and north are known, as a view that is wrong is believed just like one that is right;
 * until then it is the drawn one, which says that it is made up.
 */
export class HomeOutside {
	#from: From;
	#found = $state.raw<OutsideAnswer | 'busy' | null>(null);
	#stop = new AbortController();

	constructor(from: From) {
		this.#from = from;
		$effect(() => {
			if (this.#found === null && from.shown() && this.missing === null) void this.#ask();
		});
	}
	close() {
		this.#stop.abort();
	}

	/** A house stands on the ground; its rooms upstairs are on a drawing of their own, which can be said. */
	readonly floor = $derived.by(() => {
		const { floor, type } = this.#from.listing();
		return floor ?? (type === 'house' ? 0 : null);
	});
	/** From the way the balcony faces north is only known to within an eighth of a turn. */
	readonly #north = $derived.by(() => {
		const north = this.#from.north();
		return north && north.by !== 'balcony' ? north.at : null;
	});
	/** What is needed first, in the order it is asked for. */
	readonly missing = $derived.by((): 'place' | 'floor' | 'north' | null =>
		!isPlaceKnown(this.#from.listing())
			? 'place'
			: this.floor === null
				? 'floor'
				: this.#north === null
					? 'north'
					: null
	);
	readonly state = $derived(
		this.missing ?? (this.#found === null || this.#found === 'busy' ? 'busy' : this.#found.status)
	);
	readonly seen = $derived.by((): { view: HomeView; floor: number; north: number } | null => {
		const [found, floor, north] = [this.#found, this.floor, this.#north];
		if (!found || found === 'busy' || found.status !== 'done') return null;
		return floor === null || north === null ? null : { view: found.view, floor, north };
	});
	readonly hasGuesses = $derived(this.seen?.view.houses.some(({ isGuess }) => isGuess) ?? false);
	readonly floorText = $derived(this.floor === null ? '' : floorText(this.floor));
	readonly answer = $derived(
		this.state === 'done'
			? m.view_answer_real({ floor: this.floorText.toLowerCase() })
			: this.state === 'busy'
				? m.view_answer_busy()
				: this.state === 'floor' || this.state === 'north'
					? m.view_answer_drawn()
					: m.view_answer_none()
	);

	async #ask() {
		this.#found = 'busy';
		const url = resolve('/(app)/listings/[id]/furniture/outside', { id: this.#from.listing().id });
		const answer = await fetch(url, { signal: this.#stop.signal })
			.then((response) =>
				response.ok && !response.redirected ? (response.json() as Promise<OutsideAnswer>) : null
			)
			.catch(() => null);
		if (!this.#stop.signal.aborted) this.#found = answer ?? { status: 'failed' };
	}
}
export { floorText };
