import { error } from '@sveltejs/kit';
import { buildSummary, formatLongDate } from '#lib/finance/summary.ts';
import { m } from '#lib/paraglide/messages.js';
import { summaryFileName, summaryPdf } from '#lib/server/summary-pdf.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import type { RequestHandler } from './$types';

/** The summary behind a share link as a PDF, for the landlord (spec 7.5). */
export const GET: RequestHandler = async ({ locals, params }) => {
	const { data, error: rpcError } = await locals.supabase.rpc('shared_summary', {
		p_token: params.token,
		p_kind: 'pdf'
	});
	if (rpcError) {
		console.error('Shared summary PDF failed', rpcError.message);
		error(500, 'The summary could not be loaded');
	}
	if (!data) error(404, 'This link no longer works');

	const locale = data.language;
	const doc = buildSummary(data, { locale });
	const generated = m.summary_generated(
		{ date: formatLongDate(new Date().toISOString(), locale) },
		{ locale }
	);
	const bytes = await summaryPdf(doc, generated);

	return new Response(bytes, {
		headers: {
			...SHARED_HEADERS,
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${summaryFileName(doc)}"`
		}
	});
};
