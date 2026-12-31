import { LOG_PAGE_SIZE, logPage } from '#lib/admin-log.ts';
import { requireAdmin } from '#lib/server/admin.ts';
import type { PageServerLoad } from './$types';

/** Everything admins did in the last year (issue #122), a page at a time (`?page=`). */
export const load: PageServerLoad = async ({ locals, url }) => {
	await requireAdmin(locals);
	const page = logPage(url.searchParams.get('page'));
	// One more than the page holds, to know whether there are older ones.
	const actions = await locals.supabase.rpc('admin_actions', {
		p_limit: LOG_PAGE_SIZE + 1,
		p_offset: (page - 1) * LOG_PAGE_SIZE
	});
	if (actions.error) console.error('Admin: loading the admin log failed', actions.error.message);
	return {
		page,
		actions: actions.data?.slice(0, LOG_PAGE_SIZE) ?? null,
		older: (actions.data?.length ?? 0) > LOG_PAGE_SIZE
	};
};
