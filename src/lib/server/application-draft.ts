import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import { buildSummary } from '#lib/finance/summary.ts';
import {
	draftInstructions,
	draftPrompt,
	draftSchema,
	householdFacts,
	normalizeDraft,
	type DraftRequest
} from '#lib/listings/draft.ts';
import { aiEnabled, aiSwitchedOn, generateStructured } from '#lib/server/ai.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * Drafts a personal application message with AI (issue #22; spec 7.6). Runs
 * as the member (RLS), so only their household's listing and finances can be
 * read. What goes to the AI provider (spec 10): the message as it stands in
 * the composer, the listing's facts and text, and the household facts from
 * `preview_summary()` for only the fields the member ticked. Nothing is
 * saved: the draft goes back into the composer for the member to edit.
 */

export type DraftResult =
	| { ok: true; message: string }
	| {
			ok: false;
			/** off: no key or switched off; not_found: no such listing; failed: the call or its answer failed. */
			reason: 'off' | 'not_found' | 'failed';
	  };

export async function draftApplication(
	supabase: SupabaseClient<Database>,
	listingId: string,
	request: DraftRequest,
	options: { model?: LanguageModel } = {}
): Promise<DraftResult> {
	if (!options.model && !(aiEnabled() && (await aiSwitchedOn(supabase))))
		return { ok: false, reason: 'off' };

	const { data: listing, error } = await supabase
		.from('listing')
		.select('title, address, area, type, rooms, size_m2, rent_sek, available_from, description')
		.eq('id', listingId)
		.maybeSingle();
	if (error) console.error('Loading a listing to draft for failed', error.code, error.message);
	if (!listing) return { ok: false, reason: error ? 'failed' : 'not_found' };

	let facts: string[] = [];
	if (request.fields.length > 0) {
		const { data: payload, error: summaryError } = await supabase.rpc('preview_summary', {
			p_fields: request.fields,
			p_rent: listing.rent_sek
		});
		if (summaryError || !payload) {
			console.error('Loading finance facts for a draft failed', summaryError?.message);
			return { ok: false, reason: 'failed' };
		}
		facts = householdFacts(
			buildSummary(payload, { locale: request.language, availableFrom: listing.available_from })
		);
	}

	const result = await generateStructured({
		task: 'application-draft',
		schema: draftSchema,
		instructions: draftInstructions(request.language),
		prompt: draftPrompt({ message: request.message, listing, facts }),
		tier: 'large',
		maxOutputTokens: 1_500,
		model: options.model
	});
	if (!result.ok) return { ok: false, reason: result.reason === 'unavailable' ? 'off' : 'failed' };
	const message = normalizeDraft(result.output, request.message);
	return message ? { ok: true, message } : { ok: false, reason: 'failed' };
}
