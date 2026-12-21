import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import type { PageServerLoad } from './$types';

/** The chat page (issue #23, spec 7.17); it says so when AI is not set up or switched off. */
export const load: PageServerLoad = async ({ locals }) => ({
	available: aiEnabled() && (await aiSwitchedOn(locals.supabase))
});
