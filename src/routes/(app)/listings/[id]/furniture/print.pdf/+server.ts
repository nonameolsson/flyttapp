import { json } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { PRINT_COOKIE, printCookie, type PrintOutcome } from '#lib/plan-print.ts';
import { furnishingFileName, furnishingPdf, signsPdf } from '#lib/server/plan-pdf.ts';
import { loadRooms, planOf } from '#lib/server/moving-boxes.ts';
import { loadFurnishing, printPictures } from '#lib/server/plan-print.ts';
import { streamed } from '#lib/server/streamed.ts';
import type { RequestHandler } from './$types';

/**
 * The furniture plan to print for the day of the move (spec 7.21, 7.19), or
 * with `?signs` a page per room for its door. Made from what is saved and never
 * stored. The drawing is the landlord's, so this is only for the household.
 * `?ask` is the page's name for this download, which it gets the outcome of. Someone
 * whose session has ended is answered in `hooks.server.ts`.
 */
export const GET: RequestHandler = async ({ locals, params, url, cookies }) => {
	const tell = (outcome: PrintOutcome) => {
		const value = printCookie(url.searchParams.get('ask'), outcome);
		if (value) cookies.set(PRINT_COOKIE, value, { path: '/', httpOnly: false, maxAge: 60 });
	};
	// Returned rather than thrown, so that the cookie comes along.
	const refuse = (status: number, message: string, outcome: PrintOutcome = 'failed') => {
		tell(outcome);
		return json({ message }, { status });
	};

	const found = await loadFurnishing(locals.supabase, params.id);
	if (found === 'failed') return refuse(500, 'The furniture plan could not be made');
	if (!found) return refuse(404, 'Not found');
	const language = getLocale();
	const signs = url.searchParams.has('signs');
	if (signs && found.print.rooms.every(({ room }) => room === null))
		return refuse(404, 'Not found');

	let bytes: Uint8Array<ArrayBuffer>;
	try {
		const pictures = await printPictures(found.print.plans);
		// The signs do without it, and then only list what goes in each room.
		if (signs) {
			const plan = await planOf(locals.supabase, params.id);
			const rooms = plan ? await loadRooms(locals.supabase, plan) : [];
			bytes = await signsPdf(found, pictures, language, undefined, rooms ?? []);
		} else {
			if (!pictures) return refuse(502, 'The floor plan could not be fetched', 'drawing');
			bytes = await furnishingPdf(found, pictures, language);
		}
	} catch (cause) {
		console.error('Making a furniture plan to print failed', cause);
		return refuse(500, 'The furniture plan could not be made');
	}
	tell('done');
	return new Response(streamed(bytes), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${furnishingFileName(found.home, language, signs)}"`,
			'cache-control': 'private, no-store'
		}
	});
};
