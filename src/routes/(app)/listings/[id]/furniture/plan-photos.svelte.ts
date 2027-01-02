import { tick } from 'svelte';
import { resolve } from '$app/paths';
import { mirrorPoint, turnCompared, turnIf } from '#lib/plan-mirror.ts';
import type { Mark } from '#lib/plan-openings.ts';
import {
	isDeclined,
	MAX_OWN_PHOTOS,
	type ComparedAnswer,
	type Declined,
	type Placed,
	type Suggestion
} from '#lib/plan-photos.ts';
import type { Openings } from './openings.svelte.ts';

const BUSY_MS = 5_000;
const BUSY_TRIES = 30;
type Step = 'idle' | 'picking' | 'asking' | 'failed' | 'done';

/** A suggestion, and what a yes to it does to the plan as it is now. */
export type Open = { suggestion: Suggestion; placed: Placed };

/**
 * What photos of the home show that the plan does not (issue #403, spec 7.21), one suggestion at a
 * time while the plan is corrected. A yes only changes the draft in `Openings`, so it is undone,
 * moved and saved like a correction by hand.
 */
export class PlanPhotos {
	#from;
	#openings: Openings;
	step = $state<Step>('idle');
	/** Asking once more may help. */
	again = $state(true);
	/** Which photos the question is about. */
	source = $state<'ad' | 'own'>('ad');
	/** The ad's photos have been compared, and the answer would be the same. */
	#hasAd = $state(false);
	/** The household's own photos that are picked for the next question, and only for that. */
	picked = $state.raw<string[]>([]);
	#found = $state.raw<Suggestion[]>([]);
	unsure = $state(false);
	#declined = $state.raw<Declined[]>([]);
	/** What the member took over by hand, and the change that did it: undone, it is asked about again. */
	#taken = $state.raw<{ suggestion: Suggestion; change: number }[]>([]);
	/** What the household has said no to of what was found, the latest last. */
	readonly noes = $derived.by(() => {
		const drawing = this.#openings.drawing;
		if (!drawing) return [];
		return this.#declined.filter((no) =>
			this.#found.some((suggestion) => isDeclined(suggestion, [no], drawing))
		);
	});
	/** The last answer was a no. */
	saidNo = $state(false);
	/** The answer is here, and nothing moves until the page knows that the member waits for it. */
	waiting = $state(false);
	/** A no did not reach the server. */
	unsaved = $state(false);
	#closed = false;
	/** Goes up with each question, so that an answer to an earlier one is not shown. */
	#asked = 0;

	constructor(
		openings: Openings,
		from: {
			listing: string;
			plan: string;
			mirrored: boolean;
			/** AI can be asked. */
			ai: () => boolean;
			photos: () => { own: string[]; ad: string[] };
		}
	) {
		this.#openings = openings;
		this.#from = from;
	}

	#isMade = (change: number) => this.#openings.changes >= change;
	readonly #open = $derived.by((): Open[] =>
		this.#openings.open
			? this.#found.flatMap((suggestion) => {
					if (this.#taken.some((one) => one.suggestion === suggestion && this.#isMade(one.change)))
						return [];
					const placed = this.#openings.placed(suggestion, this.#declined);
					return placed ? [{ suggestion, placed }] : [];
				})
			: []
	);
	/** The one that is asked about now. */
	readonly now = $derived(
		this.step === 'done' && !this.waiting ? (this.#open.at(0) ?? null) : null
	);
	readonly left = $derived(this.step === 'done' ? this.#open.length : 0);
	/** There was something to suggest, which is answered or already on the plan. */
	readonly hadAny = $derived(this.#found.length > 0);
	readonly canAskAd = $derived.by(
		() => this.#from.ai() && !this.#hasAd && this.#from.photos().ad.length > 0
	);
	readonly canAskOwn = $derived.by(() => this.#from.ai() && this.#from.photos().own.length > 0);
	/** Where it is, for the drawing; nothing while something else is chosen on it. */
	readonly mark = $derived.by((): Mark | null =>
		this.now && !this.#openings.thing
			? this.#openings.markOf(this.now.placed, this.now.suggestion)
			: null
	);

	get #url() {
		return resolve('/(app)/listings/[id]/furniture/photos', { id: this.#from.listing });
	}
	#send = (method: string, body: object) =>
		fetch(this.#url, {
			method,
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify({ plan: this.#from.plan, ...body })
		});

	pick(id: string) {
		if (this.picked.includes(id)) this.picked = this.picked.filter((one) => one !== id);
		else if (!this.isFull) this.picked = [...this.picked, id];
	}
	readonly isFull = $derived(this.picked.length >= MAX_OWN_PHOTOS);

	/** Nothing is sent before this. */
	async ask(source: 'ad' | 'own', tries = BUSY_TRIES) {
		const asked = ++this.#asked;
		this.source = source;
		this.step = 'asking';
		this.waiting = false;
		this.saidNo = false;
		this.unsaved = false;
		const answer = await this.#send('POST', source === 'own' ? { own: this.picked } : {})
			.then((response) =>
				response.ok && !response.redirected ? (response.json() as Promise<ComparedAnswer>) : null
			)
			.catch(() => null);
		if (this.#closed || asked !== this.#asked) return;
		// The other member's page is asking already.
		if (answer?.state.status === 'busy' && tries > 0) {
			await new Promise((go) => setTimeout(go, BUSY_MS));
			if (!this.#closed && asked === this.#asked) await this.ask(source, tries - 1);
			return;
		}
		if (answer?.state.status !== 'done') {
			this.again = answer?.state.status !== 'failed' || answer.state.again;
			this.step = 'failed';
			return;
		}
		// The server answers as the landlord's drawing has it.
		const turn = turnIf(this.#from.mirrored);
		const state = turn(answer.state, turnCompared);
		if (state.status !== 'done') return;
		this.#found = state.compared.found;
		this.unsure = state.compared.unsure;
		this.#declined = answer.declined.map((no) => turn(no, mirrorPoint));
		this.#taken = [];
		if (source === 'ad') this.#hasAd = true;
		else this.picked = [];
		this.waiting = true;
		this.step = 'done';
	}
	/** An answer on its way is not shown. */
	cancel() {
		this.#asked += 1;
		this.step = 'idle';
	}

	/** Puts it on the plan; `adjust` leaves it chosen, to be moved by hand. */
	yes({ suggestion, placed }: Open, adjust = false) {
		this.saidNo = false;
		this.unsaved = false;
		if (!this.#openings.accept(placed, suggestion, adjust)) return false;
		if (adjust) this.#taken = [...this.#taken, { suggestion, change: this.#openings.changes }];
		return true;
	}
	/** The draft is being saved, and with it what was taken over. */
	keep() {
		this.#taken = this.#taken
			.filter(({ change }) => this.#isMade(change))
			.map(({ suggestion }) => ({ suggestion, change: 0 }));
	}
	async no({ suggestion: { kind, at } }: Open) {
		const no: Declined = { kind, ...at };
		this.#declined = [...this.#declined, no];
		this.saidNo = true;
		this.unsaved = !(await this.#save('PUT', no));
	}
	async saveNo() {
		const no = this.noes.at(-1);
		if (no) this.unsaved = !(await this.#save('PUT', no));
	}
	async undoNo() {
		const no = this.noes.at(-1);
		if (!no) return;
		this.#declined = this.#declined.filter((one) => one !== no);
		this.saidNo = false;
		// If this is not saved it is asked about now all the same, only not the next time.
		this.unsaved = false;
		await this.#save('DELETE', no);
	}
	#save = (method: 'PUT' | 'DELETE', no: Declined) =>
		this.#send(method, { no: turnIf(this.#from.mirrored)(no, mirrorPoint) })
			.then((response) => response.ok && !response.redirected)
			.catch(() => false);

	close() {
		this.#closed = true;
	}
}

/**
 * The keyboard's place goes to the next question, or to what came of it, when what was pressed
 * goes away. By id, as all of this moves to another place on the page when there is something to
 * ask.
 */
export async function land() {
	await tick();
	const at = ['photos-question', 'photos-title']
		.map((id) => document.getElementById(id))
		.find((node) => node !== null);
	at?.focus({ preventScroll: true });
	// On a phone the drawing above it is to be seen too.
	const last = [...(at?.closest('section')?.querySelectorAll('.buttons, .no') ?? [])].at(-1) ?? at;
	last?.scrollIntoView({
		block: matchMedia('(min-width: 64rem)').matches ? 'nearest' : 'end'
	});
	// In large text there is no room for both: the question is then read first.
	at?.scrollIntoView({ block: 'nearest' });
}

/** A drawing that is being mirrored because of a photo: it is compared again once it is turned. */
export const turning: { plan: string | null } = { plan: null };
