import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { RequestHandler } from './$types';

/** Costs are changed from a listing's page now; the income multiple is under About you. */
export const GET: RequestHandler = () => {
	redirect(308, resolve('/(app)/finances'));
};
