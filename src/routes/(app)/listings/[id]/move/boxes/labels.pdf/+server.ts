import { error } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { boxLabels, labelsWanted } from '#lib/moving-boxes.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { labelPdf } from '#lib/server/label-pdf.ts';
import { loadBoxRows, planOf } from '#lib/server/moving-boxes.ts';
import type { RequestHandler } from './$types';

/**
 * Labels for the saved boxes as a PDF (issue #354, spec 7.19), `?from=` and
 * `?to=`, or `?numbers=`, for some of them. Made on request and never stored. Row-level security
 * limits the boxes to the household's.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const which = labelsWanted(url.searchParams);
	if ('wrong' in which) error(400, 'Not a number');
	const plan = await planOf(locals.supabase, params.id);
	if (plan === undefined) error(500, 'The labels could not be made');
	const boxes = plan ? await loadBoxRows(locals.supabase, plan) : [];
	if (!boxes) error(500, 'The labels could not be made');
	const locale = getLocale();
	const labels = boxLabels(boxes, {
		wanted: which.wanted,
		locale,
		// During a request resolve() gives a path relative to this one.
		page: new URL(resolve('/(app)/listings/[id]/move/boxes', { id: params.id }), url).href
	});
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
