// A household's flag and dismissed signs as they change at a tap (spec 7.3,
// 7.9), by listing id.
import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';

export type ScamFlagRow = {
	id: string;
	/** A dismissed sign's key; null for a flag by hand. */
	sign: string | null;
	reason: string | null;
	created_by: string | null;
	created_at: string;
};

export const warningChanges = new Optimistic<ScamFlagRow[]>();

/** A row as the page shows it until the server's is loaded. */
export function newRow(
	sign: string | null,
	reason: string | null,
	userId: string
): (rows: ScamFlagRow[]) => ScamFlagRow[] {
	const row = {
		id: `unsaved-${sign ?? 'flag'}`,
		sign,
		reason,
		created_by: userId,
		created_at: new Date().toISOString()
	};
	return (rows) => (rows.some((other) => other.sign === sign) ? rows : [...rows, row]);
}

/** Without the flag (`sign` null), or without a dismissal. */
export function withoutRow(sign: string | null): (rows: ScamFlagRow[]) => ScamFlagRow[] {
	return (rows) => rows.filter((row) => row.sign !== sign);
}
