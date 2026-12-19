import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// An address that matches no page: answer 404 inside the app's shell, so a
// signed-in user keeps the header and tabs (src/routes/(app)/+error.svelte).
// Signed-out users never get here; the login guard sends them to /login.
export const load: PageServerLoad = () => error(404, 'Not Found');
