import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { RequestHandler } from './$types';

/** The message templates are a part of the Application page now. */
export const GET: RequestHandler = () => {
	redirect(308, `${resolve('/(app)/finances/summary')}#templates`);
};
