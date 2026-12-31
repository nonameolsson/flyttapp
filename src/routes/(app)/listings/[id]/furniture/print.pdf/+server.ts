import { error } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { furnishingFileName, furnishingPdf, signsPdf } from '#lib/server/plan-pdf.ts';
import { loadFurnishing, printPictures } from '#lib/server/plan-print.ts';
import { streamed } from '#lib/server/streamed.ts';
import type { RequestHandler } from './$types';

/**
 * The furniture plan to print for the day of the move (spec 7.21, 7.19), or
 * with `?signs` a page per room for its door. Made from what is saved and never
 * stored. The drawing is the landlord's, so this is only for the household.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const found = await loadFurnishing(locals.supabase, params.id);
	if (found === 'failed') error(500, 'The furniture plan could not be made');
	if (!found) error(404, 'Not found');
	const language = getLocale();
	const signs = url.searchParams.has('signs');
	if (signs && found.print.rooms.every(({ name }) => name === null)) error(404, 'Not found');

	let bytes: Uint8Array<ArrayBuffer>;
	if (signs) bytes = await signsPdf(found, language);
	else {
		const pictures = await printPictures(found.print.plans);
		if (!pictures) error(502, 'The floor plan could not be fetched');
		bytes = await furnishingPdf(found, pictures, language);
	}
	return new Response(streamed(bytes), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${furnishingFileName(found.home, language, signs)}"`,
			'cache-control': 'private, no-store'
		}
	});
};
