import { error } from '@sveltejs/kit';
import { createUIMessageStreamResponse, toUIMessageStream } from 'ai';
import { getLocale } from '#lib/paraglide/runtime.js';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { chatMessages, loadChatData, streamListingChat } from '#lib/server/listing-chat.ts';
import type { RequestHandler } from './$types';

/** An answer streams for up to a minute (CHAT_TIMEOUT_MS) after loading the listings. */
export const config = { maxDuration: 90 };

/**
 * One chat answer about the household's listings (issue #23, spec 7.17),
 * streamed as the AI SDK's UI message stream to the page's `Chat`. Reads as
 * the member (RLS) and stores nothing, neither of the chat nor of the changes it
 * suggests: an approved one is saved by `changes/+server.ts` (issue #157).
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	if (!aiEnabled() || !(await aiSwitchedOn(locals.supabase))) error(503, 'ai_unavailable');

	const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
	const messages = await chatMessages(body?.messages);
	if (!messages) error(400, 'question_invalid');

	const locale = getLocale();
	let data;
	try {
		data = await loadChatData(locals.supabase, locals.user.id, locale);
	} catch (loadError) {
		console.error('Loading the chat data failed', loadError);
		error(500, 'Listings could not be loaded');
	}

	const chat = streamListingChat({
		supabase: locals.supabase,
		data,
		messages,
		abortSignal: request.signal
	});
	if (!chat) error(503, 'ai_unavailable');

	return createUIMessageStreamResponse({
		stream: toUIMessageStream({
			stream: chat.result.stream,
			tools: chat.tools,
			// The page shows its own words for a failure; the details are in the logs.
			onError: () => 'failed'
		})
	});
};
