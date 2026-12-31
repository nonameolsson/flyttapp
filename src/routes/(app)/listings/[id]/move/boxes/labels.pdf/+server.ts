import { error } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import {
	blankLabels,
	boxLabels,
	copiesWanted,
	labelsWanted,
	numbersAhead
} from '#lib/moving-boxes.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { labelPdf } from '#lib/server/label-pdf.ts';
import { loadBoxRows, loadRooms, planOf } from '#lib/server/moving-boxes.ts';
import type { RequestHandler } from './$types';

/**
 * Labels as a PDF (issues #354 and #378, spec 7.19): for the saved boxes, `?from=`
 * and `?to=`, or `?numbers=`, for some of them; or with `?ahead=` that many blank
 * ones from the number `start`, for boxes that are not made yet. `?copies=1` for
 * one of each instead of two. Made on request and never stored. Row-level
 * security limits the boxes to the household's.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const which = labelsWanted(url.searchParams);
	if ('wrong' in which) error(400, 'Not a number');
	const plan = await planOf(locals.supabase, params.id);
	if (plan === undefined) error(500, 'The labels could not be made');
	if (!plan) error(404, 'Not found');
	const [boxes, rooms] = await Promise.all([
		loadBoxRows(locals.supabase, plan),
		loadRooms(locals.supabase, plan)
	]);
	if (!boxes || !rooms) error(500, 'The labels could not be made');
	const locale = getLocale();
	const copies = copiesWanted(url.searchParams);
	// During a request resolve() gives a path relative to this one.
	const page = new URL(resolve('/(app)/listings/[id]/move/boxes', { id: params.id }), url).href;
	const ahead = url.searchParams.get('ahead');
	const numbers =
		ahead === null ? [] : numbersAhead(url.searchParams.get('start') ?? '', ahead, boxes);
	if (!numbers) error(400, 'Not a number');
	const labels =
		ahead === null
			? boxLabels(boxes, { wanted: which.wanted, locale, page, rooms, copies })
			: blankLabels(numbers, { page, copies, locale });
	if (labels.length === 0) error(404, 'No boxes with these numbers');
	const name = locale === 'sv' ? 'flyttlador.pdf' : 'moving-boxes.pdf';
	return new Response(await labelPdf(labels, { title: m.boxes_labels(), locale }), {
		headers: {
			'content-type': 'application/pdf',
			// Opened rather than saved: the next step is to print it.
			'content-disposition': `inline; filename="${name}"`,
			'cache-control': 'private, no-store'
		}
	});
};
