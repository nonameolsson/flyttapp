import { requireAdmin } from '#lib/server/admin.ts';
import { voiceEnabled } from '#lib/server/soniox.ts';
import type { PageServerLoad } from './$types';

/**
 * Trying voice mode on a real phone before anything is built on it: how well
 * Swedish is heard, and what an installed app may do with the microphone.
 */
export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	return { keySet: voiceEnabled() };
};
