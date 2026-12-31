import { error } from '@sveltejs/kit';
import { listingName } from '#lib/listings/labels.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { boxListPdf } from '#lib/server/box-papers.ts';
import { loadPapers } from '#lib/server/moving-boxes.ts';
import type { RequestHandler } from './$types';

/** The boxes and furniture to tick off with a pen (issue #355, spec 7.19). Never stored. */
export const GET: RequestHandler = async ({ locals, params }) => {
	const found = await loadPapers(locals.supabase, params.id);
	if (found === 'failed') error(500, 'The list could not be made');
	if (!found || found.boxes.length === 0) error(404, 'No boxes');
	const language = getLocale();
	const name = language === 'sv' ? 'flyttlista.pdf' : 'moving-list.pdf';
	return new Response(await boxListPdf(found, { home: listingName(found.listing), language }), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `inline; filename="${name}"`,
			'cache-control': 'private, no-store'
		}
	});
};
