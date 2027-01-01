import { fail, type RequestEvent } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { parseNoteForm } from '#lib/listings/status.ts';
import { parseRatingForm } from '#lib/ratings.ts';
import { readImpression } from '#lib/server/impression.ts';
import { replyAvailable } from '#lib/server/landlord-reply.ts';
import { saveNote } from '#lib/server/listing-changes.ts';
import { tellOtherMember } from '#lib/server/status-notices.ts';

type Event = RequestEvent<{ id: string }>;

/**
 * The form actions behind the rating card (spec 7.15), shared by a home's page
 * and the last step of its viewing: the rating, and what the member said.
 */
export const ratingActions = {
	note: async ({ request, locals, params, url }: Event) => {
		const form = await request.formData();
		const body = parseNoteForm(form);
		if (!body) return fail(400, { noteError: 'invalid' as const });

		const writtenByApp = formText(form, 'source') === 'reply';
		const noteId = await saveNote(locals.supabase, params.id, body, {
			writtenByApp,
			...(formText(form, 'source') === 'impression' && { writtenDuring: 'impression' as const })
		});
		if (!noteId) return fail(500, { noteError: 'failed' as const });
		if (!writtenByApp) tellOtherMember(url.origin, params.id);
		// Notes cannot be updated: a corrected one takes the old one's place.
		// RLS allows deleting only your own.
		const replaces = formText(form, 'replaces');
		if (replaces) {
			const { error: replaceError } = await locals.supabase
				.from('listing_note')
				.delete()
				.eq('id', replaces)
				.eq('listing_id', params.id);
			if (replaceError) console.error('Replacing note failed', replaceError.code);
		}
		return { noteSaved: true, noteId };
	},

	/** The member's own rating after a viewing (spec 7.15), saved over any earlier one. */
	rate: async ({ request, locals, params, url }: Event) => {
		const parsed = parseRatingForm(await request.formData());
		if (!parsed.ok) return fail(400, { ratingError: parsed.reason });

		const { error: saveError } = await locals.supabase
			.from('listing_rating')
			.upsert(
				{ listing_id: params.id, ...parsed.rating, not_there: false },
				{ onConflict: 'listing_id,user_id' }
			);
		if (saveError) {
			console.error('Saving rating failed', saveError.code, saveError.message);
			return fail(500, { ratingError: 'invalid' as const });
		}
		tellOtherMember(url.origin, params.id);
		return { ratingSaved: true };
	},

	/**
	 * The member was not at the viewing, so they see the other's rating without
	 * one of their own. A rating they have made, on another phone, stays.
	 */
	notThere: async ({ locals, params }: Event) => {
		const { error: saveError } = await locals.supabase
			.from('listing_rating')
			.upsert(
				{ listing_id: params.id, not_there: true },
				{ onConflict: 'listing_id,user_id', ignoreDuplicates: true }
			);
		if (saveError) {
			console.error('Saving who was at the viewing failed', saveError.code, saveError.message);
			return fail(500, { ratingError: 'invalid' as const });
		}
		return { ratingSaved: true };
	},

	/** Also takes back that the member was not there. */
	deleteRating: async ({ locals, params }: Event) => {
		// RLS allows deleting only the member's own rating.
		const { error: deleteError } = await locals.supabase
			.from('listing_rating')
			.delete()
			.eq('listing_id', params.id)
			.eq('user_id', locals.user!.id);
		if (deleteError) {
			console.error('Deleting rating failed', deleteError.code, deleteError.message);
			return fail(500, { ratingError: 'invalid' as const });
		}
		return { ratingDeleted: true };
	},

	/**
	 * What a member said after a viewing, tidied into a note and suggested
	 * values (issue #196). Nothing is saved here: the note goes through `note`
	 * and the values through `rate`, once the member has looked at them.
	 */
	impression: async ({ request, locals }: Event) => {
		const text = formText(await request.formData(), 'impression');
		if (!(await replyAvailable(locals.supabase)))
			return fail(503, { impressionError: 'unavailable' as const });
		const result = await readImpression(text);
		if (!result.ok) {
			const status = result.error === 'failed' || result.error === 'unavailable' ? 503 : 400;
			return fail(status, { impressionError: result.error });
		}
		return { impression: result.impression };
	}
};
