import { error } from '@sveltejs/kit';
import { parseSummaryOptions } from '#lib/finance/finance.ts';
import { buildSummary, formatLongDate } from '#lib/finance/summary.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { summaryFileName, summaryPdf } from '#lib/server/summary-pdf.ts';
import type { RequestHandler } from './$types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The household's own landlord summary as a PDF (spec 7.5). The options come
 * from the query, or from the household's saved defaults without one. With
 * `listing=<id>` (the listing page's "Underlaget som PDF"), the listing's rent
 * is the rent to compare with and its address names the summary.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	// RLS limits both queries to the user's own household, so a listing of
	// another household is simply not found.
	const listingId = url.searchParams.get('listing');
	if (listingId !== null && !UUID.test(listingId)) error(404, 'Listing not found');
	const [household, listing] = await Promise.all([
		locals.supabase.from('household').select('summary_fields, summary_language').maybeSingle(),
		listingId
			? locals.supabase
					.from('listing')
					.select('title, address, rent_sek, available_from')
					.eq('id', listingId)
					.maybeSingle()
			: Promise.resolve(null)
	]);
	if (household.error) console.error('Summary defaults failed', household.error.message);
	if (listing && (listing.error || !listing.data)) error(404, 'Listing not found');

	const options = parseSummaryOptions(url.searchParams, getLocale(), household.data ?? undefined);
	const listingRow = listing?.data ?? null;
	const rent = listingRow?.rent_sek ?? options.rent;

	const { data, error: rpcError } = await locals.supabase.rpc('preview_summary', {
		p_fields: options.fields,
		p_rent: rent
	});
	if (rpcError || !data) {
		console.error('Summary PDF failed', rpcError?.message);
		error(500, 'The summary could not be loaded');
	}

	const locale = options.language;
	const home = listingRow ? listingRow.address || listingRow.title : null;
	const doc = buildSummary(data, {
		locale,
		listing: home,
		availableFrom: listingRow?.available_from
	});
	const generated = m.summary_generated(
		{ date: formatLongDate(new Date().toISOString(), locale) },
		{ locale }
	);
	const bytes = await summaryPdf(doc, generated);

	return new Response(bytes, {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${summaryFileName(doc, home)}"`,
			'cache-control': 'private, no-store'
		}
	});
};
