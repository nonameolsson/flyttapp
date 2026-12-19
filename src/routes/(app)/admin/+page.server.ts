import { requireAdmin } from '#lib/server/admin.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import type { PageServerLoad } from './$types';

/**
 * The admin overview: what needs attention, and one line per section. The
 * setup checks and fetch runs come from the layout.
 */
export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);

	const [overview, alertRuns, landlords] = await Promise.all([
		locals.supabase.rpc('admin_overview'),
		locals.supabase
			.from('alert_run')
			.select('*')
			.order('started_at', { ascending: false })
			.limit(1),
		loadLandlords(locals.supabase)
	]);
	if (overview.error) console.error('Admin: loading households failed', overview.error.message);
	if (alertRuns.error) console.error('Admin: loading alert runs failed', alertRuns.error.message);

	return {
		households: overview.data ?? [],
		lastAlertRun: alertRuns.data?.[0] ?? null,
		landlords
	};
};
