import { fail, type RequestEvent } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';

/**
 * Whether the member has stopped looking for a home (spec 7.19): asked once for
 * each signed home, on Flytten, and taken back under Vi or Notiser.
 */
export async function answerSearch({ request, locals }: RequestEvent) {
	const form = await request.formData();
	const over = formText(form, 'over');
	if (over !== 'yes' && over !== 'no' && over !== 'undo') return fail(400, { searchError: true });
	const { data: home } = await locals.supabase
		.from('listing')
		.select('id')
		.eq('id', formText(form, 'listing'))
		.maybeSingle();
	if (!home) return fail(404, { searchError: true });
	const { error } = await locals.supabase
		.from('user_preferences')
		.update({
			// Undone: as before the answer, with the question there again.
			search_asked_listing_id: over === 'undo' ? null : home.id,
			...(over === 'no' ? {} : { alerts_paused: over === 'yes' })
		})
		.eq('user_id', locals.user!.id);
	if (error) {
		console.error('Saving whether the search is over failed', error.code, error.message);
		return fail(500, { searchError: true });
	}
	return over === 'undo' ? { searchAsked: true } : { searchOver: over === 'yes' };
}

/** The member looks again: alerts about new homes come back, and the tabs with them. */
export async function resumeSearch({ locals }: Pick<RequestEvent, 'locals'>): Promise<boolean> {
	const { error } = await locals.supabase
		.from('user_preferences')
		.update({ alerts_paused: false })
		.eq('user_id', locals.user!.id);
	if (error) console.error('Turning alerts on again failed', error.code, error.message);
	return !error;
}
