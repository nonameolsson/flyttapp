import { error } from '@sveltejs/kit';
import { exportFileName } from '#lib/account/export.ts';
import type { RequestHandler } from './$types';

/**
 * The signed-in member's own data as a JSON file (spec 7.1, 10; GDPR art. 15
 * and 20). What goes in or out is decided in `public.export_my_data()`, which
 * runs as the user; this only hands the answer over as a download.
 */
export const GET: RequestHandler = async ({ locals }) => {
	const { data, error: rpcError } = await locals.supabase.rpc('export_my_data');
	if (rpcError || !data) {
		console.error('Data export failed', rpcError?.code, rpcError?.message);
		error(500, 'Your data could not be exported');
	}

	return new Response(JSON.stringify(data, null, 2), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="${exportFileName(new Date())}"`,
			'cache-control': 'private, no-store'
		}
	});
};
