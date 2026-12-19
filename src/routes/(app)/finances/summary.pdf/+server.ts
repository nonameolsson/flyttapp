import { error } from '@sveltejs/kit';
import { parseSummaryOptions } from '#lib/finance/finance.ts';
import { buildSummary, formatLongDate } from '#lib/finance/summary.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { summaryFileName, summaryPdf } from '#lib/server/summary-pdf.ts';
import type { RequestHandler } from './$types';

/** The household's own landlord summary as a PDF (spec 7.5), with the options in the query. */
export const GET: RequestHandler = async ({ locals, url }) => {
	const options = parseSummaryOptions(url.searchParams, getLocale());
	const { data, error: rpcError } = await locals.supabase.rpc('preview_summary', {
		p_fields: options.fields,
		p_rent: options.rent
	});
	if (rpcError || !data) {
		console.error('Summary PDF failed', rpcError?.message);
		error(500, 'The summary could not be loaded');
	}

	const locale = options.language;
	const doc = buildSummary(data, { locale });
	const generated = m.summary_generated(
		{ date: formatLongDate(new Date().toISOString(), locale) },
		{ locale }
	);
	const bytes = await summaryPdf(doc, generated);

	return new Response(bytes, {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${summaryFileName(doc)}"`,
			'cache-control': 'private, no-store'
		}
	});
};
