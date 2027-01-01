import { error } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { calendarFile } from '#lib/ics.ts';
import { forCalendar, partEvent } from '#lib/invite-calendar.ts';
import { todayIn } from '#lib/queues.ts';
import { sharedHelperPage } from '#lib/server/helper-link.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import type { RequestHandler } from './$types';

/** What this friend has said yes to, as a calendar file (spec 7.19, issue #420). */
export const GET: RequestHandler = async (event) => {
	const { params, url } = event;
	const link = await sharedHelperPage(event, params.token, false);
	if (link === undefined) error(500, 'The calendar could not be made');
	const parts = forCalendar(link?.mine?.parts ?? [], todayIn('Europe/Stockholm'));
	if (!link || parts.length === 0) error(404, 'Not found');
	const now = new Date();
	const page = {
		url: new URL(resolve('/helpers/[token]', { token: params.token }), url.origin).href,
		host: url.hostname
	};
	return new Response(
		calendarFile(
			parts.map((part) => ({
				...partEvent(part, page, link.locale),
				// Added again after a change, it takes the place of the one before.
				sequence: Math.floor(now.getTime() / 60_000)
			})),
			'Move',
			now
		),
		{
			headers: {
				...SHARED_HEADERS,
				'content-type': 'text/calendar; charset=utf-8',
				// Shown by the phone's calendar, not put among its downloads.
				'content-disposition': 'inline; filename="flytt.ics"'
			}
		}
	);
};
