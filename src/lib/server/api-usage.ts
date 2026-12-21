import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiService, Database } from '#lib/supabase/database.types.ts';

/**
 * Adds `calls` to today's count of an external API (issue #123), for Admin >
 * Översikt. Counting is a nicety: it never throws, and a failure (or a
 * missing client, as in tests) is only logged.
 */
export async function recordApiUsage(
	admin: SupabaseClient<Database> | null,
	service: ApiService,
	calls = 1
): Promise<void> {
	if (!admin || calls <= 0) return;
	try {
		const { error } = await admin.rpc('record_api_usage', { p_service: service, p_calls: calls });
		// Before its migration is applied the function is missing.
		if (error) console.error(`Counting ${service} calls failed`, error.message);
	} catch (err) {
		console.error(`Counting ${service} calls failed`, err instanceof Error ? err.message : err);
	}
}
