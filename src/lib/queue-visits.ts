/**
 * Which landlords' pages were opened from Us > Queues today (spec 7.14), so that
 * the step after it still leads when the phone has closed the app meanwhile.
 * Ids only, in this browser, cleared at sign-out.
 */
const KEY = 'queue-visits';

export function readVisits(storage: Pick<Storage, 'getItem'>, today: string): string[] {
	try {
		const kept = JSON.parse(storage.getItem(KEY) ?? 'null') as { day?: unknown; ids?: unknown };
		if (kept?.day !== today || !Array.isArray(kept.ids)) return [];
		return kept.ids.filter((id): id is string => typeof id === 'string');
	} catch {
		return [];
	}
}

export function keepVisits(
	storage: Pick<Storage, 'setItem'>,
	today: string,
	ids: readonly string[]
): void {
	try {
		storage.setItem(KEY, JSON.stringify({ day: today, ids }));
	} catch {
		// Full or blocked: the step is then only remembered while the page is open.
	}
}

export const dropQueueVisits = (storage: Pick<Storage, 'removeItem'>): void =>
	storage.removeItem(KEY);
