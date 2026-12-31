import type { ListingStatusName } from '#lib/supabase/database.types.ts';

/** The rows of a home's page (spec 7.2). */
export type PageRow = 'visit' | 'application' | 'home' | 'place' | 'money' | 'trust';

const ABOUT: PageRow[] = ['home', 'place', 'money', 'trust'];

/**
 * The rows in the order a stage needs them: about the home while it is judged,
 * the viewing around a viewing, the application once it is sent. Warning signs
 * and an offer put the contract first.
 */
export function pageRows(
	status: ListingStatusName,
	{ viewingPassed, warned }: { viewingPassed: boolean; warned: boolean }
): PageRow[] {
	const rows: PageRow[] =
		status === 'new' || status === 'saved'
			? [...ABOUT, 'visit', 'application']
			: status !== 'viewing_booked'
				? ['application', 'visit', ...ABOUT]
				: viewingPassed
					? ['visit', 'application', ...ABOUT]
					: ['visit', 'home', 'application', 'place', 'money', 'trust'];
	return warned || status === 'offered'
		? ['trust', ...rows.filter((row) => row !== 'trust')]
		: rows;
}
