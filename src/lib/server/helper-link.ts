import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { HELPER_LINK_DAYS, helperPage, type HelperPage } from '#lib/helper-link.ts';
import type { Language } from '#lib/supabase/database.types.ts';

/**
 * A helper who has opened their link and scans the code on a moving box sees
 * the box's room instead of the sign-in page (spec 7.19). The code's address is
 * behind login, so the link is remembered in a cookie that only those addresses get.
 */
const COOKIE = 'helper_link';
const BOX_PATH = /^\/listings\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/move\/boxes\/?$/i;

export type SharedHelperPage = { locale: Language; shown: HelperPage };

/** What a link shows now; null when it has ended, undefined when the database did not answer. */
export async function sharedHelperPage(
	{ locals }: Pick<RequestEvent, 'locals'>,
	token: string,
	log: boolean
): Promise<SharedHelperPage | null | undefined> {
	const { data, error } = await locals.supabase.rpc('shared_helper_page', {
		p_token: token,
		p_log: log
	});
	if (error) {
		console.error('Helper page failed', error.code, error.message);
		return undefined;
	}
	return data && { locale: data.language, shown: helperPage(data, data.language) };
}

export function rememberHelperLink(cookies: Cookies, token: string): void {
	cookies.set(COOKIE, token, {
		path: '/listings',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: HELPER_LINK_DAYS.max * 24 * 60 * 60
	});
}

/** The home and the box that a label's code names; null for any other address. */
function labelOf(url: URL): { listing: string; box: string } | null {
	const listing = BOX_PATH.exec(url.pathname)?.[1];
	const box = url.searchParams.get('box') ?? '';
	return listing && /^\d{1,3}$/.test(box) ? { listing, box } : null;
}

/** Sign-in, which after a label also says what a helper can do. */
export const signInPath = (url: URL) => (labelOf(url) ? '/login?label' : '/login');

/**
 * Where a scanned label leads someone who is not signed in: to the helpers' page,
 * when their link still works and is about the same home. Null for the sign-in page.
 */
export async function helperPathFor({
	cookies,
	locals,
	url
}: Pick<RequestEvent, 'cookies' | 'locals' | 'url'>): Promise<string | null> {
	const label = labelOf(url);
	const token = cookies.get(COOKIE);
	if (!label || !token) return null;
	const { data, error } = await locals.supabase.rpc('shared_helper_page', {
		p_token: token,
		p_log: false,
		p_listing_id: label.listing
	});
	if (error) console.error('Checking a helper link failed', error.code, error.message);
	return data ? `/helpers/${token}?box=${label.box}&label` : null;
}
