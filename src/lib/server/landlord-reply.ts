import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import { applicationReadiness } from '#lib/finance/readiness.ts';
import {
	cleanReply,
	normalizeReply,
	replyInstructions,
	replyPrompt,
	replySchema,
	type ReadReply,
	type ReplyDocument
} from '#lib/listings/reply.ts';
import { swedishToday } from '#lib/server/describe-wishes.ts';
import { aiEnabled, aiSwitchedOn, generateStructured } from '#lib/server/ai.ts';
import type { ApplicationItem, Database } from '#lib/supabase/database.types.ts';

/**
 * Reads a landlord's reply (issue #159): one call to the small model, from the
 * pasted text and today's date only (spec 10). Neither the text nor the
 * reading is saved; the page shows the suggestions and the member saves the
 * ones that are right.
 */

export type ReplyError = 'empty' | 'too_long' | 'unavailable' | 'failed' | 'nothing';

export async function readReply(
	raw: string,
	options: { locale?: string; today?: string; model?: LanguageModel } = {}
): Promise<{ ok: true; reply: ReadReply } | { ok: false; error: ReplyError }> {
	const cleaned = cleanReply(raw);
	if (!cleaned.ok) return { ok: false, error: cleaned.reason };

	const today = options.today ?? swedishToday();
	const result = await generateStructured({
		task: 'landlord-reply',
		schema: replySchema,
		instructions: replyInstructions(options.locale ?? 'sv'),
		prompt: replyPrompt(cleaned.text, today),
		tier: 'small',
		maxOutputTokens: 1_500,
		model: options.model
	});
	if (!result.ok)
		return { ok: false, error: result.reason === 'unavailable' ? 'unavailable' : 'failed' };
	const reply = normalizeReply(result.output, cleaned.text, today);
	return reply ? { ok: true, reply } : { ok: false, error: 'nothing' };
}

/** Who has a checklist document ready: nobody missing it, or the members who are. */
export type DocumentState = { item: ApplicationItem; ready: boolean; missing: string[] };

/**
 * How far the household is with the documents the landlord asks for, from the
 * "Redo att söka" checklist (spec 7.5). Read as the member, never sent to the
 * AI. Empty when the checklist cannot be read.
 */
export async function documentStates(
	supabase: SupabaseClient<Database>,
	documents: readonly ReplyDocument[]
): Promise<DocumentState[]> {
	const items = documents.flatMap((document) => (document.item ? [document.item] : []));
	if (items.length === 0) return [];
	const [members, finances, checks] = await Promise.all([
		supabase.from('profile').select('id').order('created_at'),
		supabase.from('finance_profile').select('*'),
		supabase.from('application_check').select('*')
	]);
	const error = members.error ?? finances.error ?? checks.error;
	if (error || !members.data || !finances.data || !checks.data) {
		console.error('Loading the checklist for a reply failed', error?.code, error?.message);
		return [];
	}
	const readiness = applicationReadiness(
		members.data.map((member) => member.id),
		finances.data,
		checks.data
	);
	return items.map((item) => {
		const states = readiness.members.map((member) => ({
			userId: member.userId,
			state: member.items.find((entry) => entry.item === item)?.state
		}));
		const missing = states
			.filter(({ state }) => state === 'missing' || state === 'stale')
			.map(({ userId }) => userId);
		return {
			item,
			missing,
			ready: missing.length === 0 && states.some(({ state }) => state === 'ready')
		};
	});
}

/** Whether the field is shown: a key is set and admins have not switched AI off. */
export async function replyAvailable(supabase: SupabaseClient<Database>): Promise<boolean> {
	return aiEnabled() && (await aiSwitchedOn(supabase));
}
