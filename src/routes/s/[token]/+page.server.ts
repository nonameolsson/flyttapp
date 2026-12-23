import { error } from '@sveltejs/kit';
import { buildSummary, formatLongDate } from '#lib/finance/summary.ts';
import { m } from '#lib/paraglide/messages.js';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import type { PageServerLoad } from './$types';

/** A landlord opening a share link (spec 7.5). No sign-in; the token is the key. */
export const load: PageServerLoad = async ({ locals, params, setHeaders }) => {
	setHeaders(SHARED_HEADERS);

	const { data, error: rpcError } = await locals.supabase.rpc('shared_summary', {
		p_token: params.token
	});
	if (rpcError) {
		console.error('Shared summary failed', rpcError.message);
		error(500, 'The summary could not be loaded');
	}
	if (!data) return { doc: null, validUntil: null };

	const locale = data.language;
	return {
		doc: buildSummary(data, { locale }),
		validUntil: m.shared_valid_until({ date: formatLongDate(data.expires_at, locale) }, { locale }),
		download: m.summary_download({}, { locale }),
		sharedBy: m.shared_by({}, { locale })
	};
};
