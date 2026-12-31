import { formatNumber } from '#lib/listings/labels.ts';
import type { KeptSentence, TownUnsure } from '#lib/kept-sentence.ts';
import type { VisitorTown } from '#lib/server/visitor-towns.ts';
import {
	EVEN_WEIGHTS,
	rentProblem,
	VISITOR_DEFAULTS,
	visitorRent,
	type VisitorWeights,
	type VisitorWishes
} from '#lib/visitor.ts';

/** Where the sentence stands on the page: at the top, and once more at the end. */
export type SentencePlace = 'start' | 'end';

/** A sentence the server sent back, because its rent will not do. */
interface Refused {
	town: string;
	picked: VisitorTown | null;
	roomsMin: number;
	rent: string;
	weights: VisitorWeights;
}

/**
 * The visitor's search (spec 7.22): one for both places it is written, so that
 * what is changed in one is changed in the other. Coming back from signing up
 * finds it as it was left.
 */
export class Sentence {
	town = $state('');
	picked = $state<VisitorTown | null>(null);
	/** What is the matter with a name that was typed and not picked. */
	unsure = $state<TownUnsure | null>(null);
	/** Whether the town search has been running long enough to say so. */
	searching = $state(false);
	roomsMin = $state<number>(VISITOR_DEFAULTS.roomsMin);
	rentText = $state('');
	/** The last rent that could be read, so the scores stand still while one is typed. */
	rentMax = $state<number>(VISITOR_DEFAULTS.rentMax);
	weights = $state<VisitorWeights>({ ...EVEN_WEIGHTS });
	/** Whether the rent field has been left, or its rent refused. */
	rentLeft = $state(false);
	/** Where it was last written in, which is where a wrong rent is asked about. */
	place = $state<SentencePlace>('start');

	readonly townId = $derived(this.picked?.id ?? null);
	readonly rent = $derived(visitorRent(this.rentText));
	readonly rentWrong = $derived(this.rentLeft ? rentProblem(this.rentText) : null);

	constructor(refused: Refused | null, wishes: VisitorWishes | null, picked: VisitorTown | null) {
		this.rentMax = wishes?.rentMax ?? VISITOR_DEFAULTS.rentMax;
		this.town = refused?.town ?? wishes?.town ?? '';
		this.picked = refused ? refused.picked : picked;
		this.roomsMin = refused?.roomsMin ?? wishes?.roomsMin ?? VISITOR_DEFAULTS.roomsMin;
		this.rentText = refused?.rent ?? formatNumber(this.rentMax);
		this.weights = { ...(refused?.weights ?? wishes?.weights ?? EVEN_WEIGHTS) };
		this.rentLeft = refused !== null;
	}

	/** As it stands, with the last rent that could be read. */
	readonly kept = $derived<KeptSentence>({
		wishes: {
			town: this.town.trim(),
			townId: this.townId,
			roomsMin: this.roomsMin,
			rentMax: this.rentMax,
			weights: { ...this.weights }
		},
		picked: this.picked,
		unsure: this.unsure
	});

	/** Puts back what this tab had, which is newer than what was last sent. */
	restore({ wishes, picked, unsure }: KeptSentence) {
		// The server may have linked a town that was only typed here.
		const linked = picked ?? (this.town === wishes.town ? this.picked : null);
		this.town = wishes.town;
		this.picked = linked;
		this.unsure = linked ? null : unsure;
		this.roomsMin = wishes.roomsMin;
		this.useRent(wishes.rentMax);
		this.weights = { ...wishes.weights };
	}

	pick(town: VisitorTown) {
		this.picked = town;
		this.unsure = null;
	}

	unpick() {
		this.picked = null;
		this.unsure = null;
	}

	#pause: ReturnType<typeof setTimeout> | undefined;

	/** Follows the rent as it is typed, at each pause: "12000" is not 1,200 on the way. */
	typeRent() {
		clearTimeout(this.#pause);
		this.#pause = setTimeout(() => this.#readRent(), 500);
	}

	#readRent() {
		clearTimeout(this.#pause);
		if (this.rent !== null) this.rentMax = this.rent;
	}

	leaveRent() {
		this.#readRent();
		this.rentLeft = true;
		if (this.rent !== null) this.rentText = formatNumber(this.rent);
	}

	useRent(value: number) {
		clearTimeout(this.#pause);
		this.rentMax = value;
		this.rentText = formatNumber(value);
	}
}
