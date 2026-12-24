/**
 * How a home is let (spec 7.2): by time in a queue, second-hand, or not known.
 * A queue is known per landlord, once its own rules have been read; it is never
 * guessed from a listing's text. Add a landlord, by its id in the `landlord`
 * table, with a link to the rules and the day they were read, and read them
 * again before changing an entry.
 */
import type { ContractType } from '#lib/supabase/database.types.ts';

export type Letting = 'queue' | 'second_hand' | 'unknown';

type Queue = {
	/** The rules that say the queue decides. */
	url: string;
	/** The day they were read, YYYY-MM-DD. */
	readAt: string;
};

export const QUEUE_LANDLORDS: Record<string, Queue> = {
	simrishamns_bostader: {
		url: 'https://www.simrishamnsbostader.se/Content/Document/ca403834-d60c-4335-9c17-0a675f01e611',
		readAt: '2026-12-23'
	},
	// MKB lets through Boplats Syd, whose rules say how the queue decides.
	mkb_fastighets_ab: {
		url: 'https://boplatssyd.se/other-languages/queueing-rules',
		readAt: '2026-12-23'
	},
	stangastaden: {
		url: 'https://www.stangastaden.se/sokledigt/sa-soker-du-bostad/kopoang/',
		readAt: '2026-12-23'
	},
	// By points, 10 a day; a few homes (BoLotto) go by lot among those who applied.
	telge_bostader: {
		url: 'https://www.telge.se/bostader/bli-hyresgast/var-bostadsko/',
		readAt: '2026-12-24'
	},
	sollentunahem: {
		url: 'https://www.sollentunahem.se/soeker-bostad/uthyrningspolicy-foer-bostad/',
		readAt: '2026-12-24'
	},
	// By days in Balder's own queue, among those who meet its letting guidelines.
	balder: {
		url: 'https://www.balder.se/bostadsko',
		readAt: '2026-12-24'
	},
	// An agency for many landlords; every home goes to the longest queue time.
	bostadsformedlingen_stockholm: {
		url: 'https://bostad.stockholm.se/sa-gar-det-till/regler/Regler/',
		readAt: '2026-12-24'
	}
};

/** The queue landlord among a home's sources, if any. */
export function queueLandlordOf(sources: string[]): (Queue & { id: string }) | null {
	const id = sources.find((source) => Object.hasOwn(QUEUE_LANDLORDS, source));
	return id ? { id, ...QUEUE_LANDLORDS[id] } : null;
}

/** A home merged from several sources goes by queue if any of them is such a landlord. */
export function lettingOf(contract: ContractType, sources: string[]): Letting {
	if (queueLandlordOf(sources)) return 'queue';
	return contract === 'second_hand' ? 'second_hand' : 'unknown';
}
