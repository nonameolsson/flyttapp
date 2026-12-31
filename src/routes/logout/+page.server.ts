import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => redirect(303, '/');

export const actions: Actions = {
	// Only this device, unless every device was asked for (Settings > Account).
	default: async ({ request, locals }) => {
		const everywhere = (await request.formData()).get('everywhere') === 'on';
		await locals.supabase.auth.signOut({ scope: everywhere ? 'global' : 'local' });
		// The sign-in page then clears what was kept on the device.
		redirect(303, '/login?signed_out');
	}
};
