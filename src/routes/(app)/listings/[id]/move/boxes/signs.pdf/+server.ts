import { error } from '@sveltejs/kit';
import { listingName } from '#lib/listings/labels.ts';
import { roomsInUse } from '#lib/moving-day.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { boxSignsPdf } from '#lib/server/box-papers.ts';
import { loadPapers } from '#lib/server/moving-boxes.ts';
import type { RequestHandler } from './$types';

/** A sign for the door of each room that boxes go to (issue #378, spec 7.19). Never stored. */
export const GET: RequestHandler = async ({ locals, params }) => {
	const found = await loadPapers(locals.supabase, params.id);
	if (found === 'failed') error(500, 'The signs could not be made');
	const rooms = found ? roomsInUse(found.rooms, found.boxes) : [];
	if (!found || rooms.length === 0) error(404, 'No rooms');
	const language = getLocale();
	const name = language === 'sv' ? 'dorrskyltar.pdf' : 'door-signs.pdf';
	return new Response(await boxSignsPdf(rooms, { home: listingName(found.listing), language }), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `inline; filename="${name}"`,
			'cache-control': 'private, no-store'
		}
	});
};
