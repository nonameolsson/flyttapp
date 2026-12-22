import { error, json } from '@sveltejs/kit';
import { isValidTimeZone } from '#lib/alerts.ts';
import { changeOf, parseChangeRequest } from '#lib/listings/ask-actions.ts';
import { saveAction } from '#lib/server/listing-actions.ts';
import { tellOtherMember } from '#lib/server/status-notices.ts';
import { FALLBACK_TIME_ZONE } from '#lib/server/listing-chat.ts';
import type { RequestHandler } from './$types';

const STATUS = { invalid: 400, changed: 409, failed: 500 } as const;

/**
 * Saves one change the member approved in the chat (issue #157, spec 7.17), or
 * takes it back. Apart from the chat's own endpoint, so an approved change is
 * saved at the tap: it waits neither for the other suggestions nor for the
 * model, and needs no AI. As the member (RLS).
 */
export const POST: RequestHandler = async ({ request, locals, url }) => {
	if (!locals.user) error(401, 'Not signed in');
	const change = parseChangeRequest(await request.json().catch(() => null));
	if (!change) error(400, 'invalid');

	const { data: preferences } = await locals.supabase
		.from('user_preferences')
		.select('time_zone')
		.eq('user_id', locals.user.id)
		.single();
	const zone = preferences?.time_zone;
	const timeZone = zone && isValidTimeZone(zone) ? zone : FALLBACK_TIME_ZONE;
	const result = await saveAction(locals.supabase, { userId: locals.user.id, timeZone }, change);
	if (!result.ok) error(STATUS[result.problem], result.problem);
	// A note is not told about; for an unchanged status nothing is queued to send.
	const saved = changeOf(change.name, change.input, timeZone);
	if (saved && saved.change.name !== 'add_note') tellOtherMember(url.origin, saved.listingId);
	return json(result.outcome);
};
