import { error } from '@sveltejs/kit';
import { buildReport, reportPhotoIds } from '#lib/inspection-report.ts';
import { listingName } from '#lib/listings/labels.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { inspectionPdf, reportFileName } from '#lib/server/inspection-pdf.ts';
import { loadInspection, loadReportPhotos } from '#lib/server/inspection.ts';
import type { RequestHandler } from './$types';

/** Sent in pieces: Vercel refuses a response over 4.5 MB unless it is streamed. */
const CHUNK = 256 * 1024;

function streamed(bytes: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array> {
	let at = 0;
	return new ReadableStream({
		pull(controller) {
			controller.enqueue(bytes.subarray(at, at + CHUNK));
			at += CHUNK;
			if (at >= bytes.length) controller.close();
		}
	});
}

/**
 * The report of a move-in inspection as a PDF (issue #224, spec 7.19), made from
 * what is saved, in the language of `?lang=`. Row-level security limits every
 * query and file to the household, so another's listing has no inspection here.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const asked = url.searchParams.get('lang');
	const locale = asked === 'sv' || asked === 'en' ? asked : getLocale();
	const [listing, inspection, members, preferences] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('title, address, type')
			.eq('id', params.id)
			.maybeSingle(),
		loadInspection(locals.supabase, params.id),
		locals.supabase.from('profile').select('display_name').order('display_name'),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.maybeSingle()
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || inspection === 'failed') error(500, 'The report could not be made');
	if (!listing.data || !inspection) error(404, 'Not found');

	const doc = buildReport({
		inspection,
		home: listingName(listing.data),
		tenants: (members.data ?? []).flatMap((member) => member.display_name?.trim() || []),
		locale,
		timeZone: preferences.data?.time_zone ?? 'Europe/Stockholm',
		now: new Date()
	});
	const photos = await loadReportPhotos(locals.supabase, params.id, reportPhotoIds(doc));
	if (!photos) error(500, 'A photo could not be fetched. Try again.');
	const bytes = await inspectionPdf(doc, photos.files, { small: photos.small });

	return new Response(streamed(bytes), {
		headers: {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="${reportFileName(doc)}"`,
			'cache-control': 'private, no-store'
		}
	});
};
