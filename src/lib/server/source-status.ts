import { sourceStatuses, type SourceStatus } from '#lib/source-status.ts';
import { loadAdapters, loadHouseholdAreas, sourcesInUse } from '#lib/server/sources/index.ts';
import { createAdminClient } from '#lib/server/supabase.ts';

/**
 * Every source's status for the admin pages. Callers must have checked the
 * admin role: which sources are in use is read across households with the
 * secret key. A failed read gives null and is logged, so the admin pages
 * still load and can say that they don't know.
 */
export async function loadSourceStatus(locals: App.Locals): Promise<SourceStatus[] | null> {
	const admin = createAdminClient();
	try {
		const [adapters, households, status, pauses] = await Promise.all([
			loadAdapters(admin),
			loadHouseholdAreas(admin),
			locals.supabase.rpc('admin_source_status'),
			locals.supabase.rpc('admin_source_pauses')
		]);
		if (status.error) throw new Error(`Loading source status failed: ${status.error.message}`);
		if (pauses.error) throw new Error(`Loading paused sources failed: ${pauses.error.message}`);
		return sourceStatuses(
			adapters.map((adapter) => adapter.name),
			status.data,
			new Set(pauses.data.map((pause) => pause.source)),
			new Set(sourcesInUse(adapters, households))
		);
	} catch (err) {
		console.error('Admin: loading source status failed', err);
		return null;
	}
}
