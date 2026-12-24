import { text } from '@sveltejs/kit';
import type { Fill } from '#lib/autofill/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { aiSwitchedOn } from '#lib/server/ai.ts';
import { answerForm, readForm } from '#lib/server/autofill.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { RequestHandler } from './$types';

/**
 * The answers to a landlord's application form (spec 7.20), for the iPhone
 * shortcut: it sends `{ page }`, the form's questions as JSON text, with the
 * member's own key as `Authorization: Bearer`. Nothing of the form is stored.
 *
 * The answer goes straight into the shortcut's next script, so it is always
 * JSON as plain text with a message to show, also when something is wrong.
 */
const MAX_BODY = 200_000;

function reply(message: string, fills: Fill[] = []): Response {
	// U+2028 and U+2029 end a line inside a script's string in old engines.
	const body = JSON.stringify({ fills, message })
		.replaceAll('\u2028', '\\u2028')
		.replaceAll('\u2029', '\\u2029');
	return text(body, {
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
	});
}

export const POST: RequestHandler = async ({ request }) => {
	const key = /^Bearer\s+([0-9a-f]{64})$/i.exec(
		(request.headers.get('authorization') ?? '').trim()
	)?.[1];
	if (!key) return reply(m.autofill_reply_key());

	const supabase = createAdminClient();
	const { data, error } = await supabase.rpc('autofill_data', { p_key: key.toLowerCase() });
	if (error) {
		console.error('Reading the autofill data failed', error.code, error.message);
		return reply(m.autofill_reply_failed());
	}
	if (!data) return reply(m.autofill_reply_key());
	const locale = { locale: data.language };

	const raw = await request.text();
	let page: unknown;
	try {
		page = raw.length > MAX_BODY ? null : (JSON.parse(raw) as { page?: unknown } | null)?.page;
	} catch {
		page = null;
	}
	const questions = readForm(typeof page === 'string' ? page : JSON.stringify(page ?? null));
	if (!questions || questions.length === 0) return reply(m.autofill_reply_no_form({}, locale));

	const { fills, missing } = await answerForm(questions, data, {
		ai: await aiSwitchedOn(supabase)
	});
	if (fills.length === 0) return reply(m.autofill_reply_nothing({}, locale));
	return reply(
		[
			fills.length === 1
				? m.autofill_reply_filled_one({}, locale)
				: m.autofill_reply_filled({ count: fills.length }, locale),
			missing.length > 0 ? m.autofill_reply_missing({}, locale) : null,
			m.autofill_reply_check({}, locale)
		]
			.filter(Boolean)
			.join(' '),
		fills
	);
};
