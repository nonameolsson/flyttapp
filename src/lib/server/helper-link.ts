import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { HELPER_LINK_DAYS, helperPage, type HelperPage } from '#lib/helper-link.ts';
import type { InvitePayload, Language, MoveAnswer } from '#lib/supabase/database.types.ts';

/**
 * A helper who has opened their link and scans the code on a moving box sees
 * the box's room instead of the sign-in page (spec 7.19). The code's address is
 * behind login, so the link is remembered in a cookie that only those addresses get.
 */
const COOKIE = 'helper_link';
/**
 * Lets a friend change their answer: a random id, made when they first answer and
 * sent only to the helpers' pages. It says nothing about who they are.
 */
const GUEST = 'helper_guest';
/**
 * Lets a friend see and remove the photos they have sent. Kept apart from the one above,
 * so that nothing says that the photos and an answer are from the same person.
 */
const PHOTOS = 'helper_photos';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** As long as a link can work. */
const MAX_AGE = HELPER_LINK_DAYS.most * 24 * 60 * 60;
const BOX_PATH = /^\/listings\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/move\/boxes\/?$/i;

export type SharedHelperPage = {
	locale: Language;
	shown: HelperPage;
	/** Null until the household opens it. */
	invite: InvitePayload | null;
	/** It has been open and is not any more. */
	closed: boolean;
	/** Friends can send photos now (issue #436). */
	photos: boolean;
	/** The last part of the move is over. */
	moved: boolean;
	/** What this browser has answered. */
	mine: MoveAnswer | null;
};

/** What a link shows now; null when it has ended, undefined when the database did not answer. */
export async function sharedHelperPage(
	event: Pick<RequestEvent, 'cookies' | 'locals'>,
	token: string,
	log: boolean
): Promise<SharedHelperPage | null | undefined> {
	const [{ data, error }, mine] = await Promise.all([
		event.locals.supabase.rpc('shared_helper_page', { p_token: token, p_log: log }),
		myAnswer(event, token)
	]);
	if (error) {
		console.error('Helper page failed', error.code, error.message);
		return undefined;
	}
	return (
		data && {
			locale: data.language,
			shown: helperPage(data, data.language),
			// The app before this function's newest version gives none.
			invite: data.invite ?? null,
			closed: data.invite_closed ?? false,
			photos: data.photos ?? false,
			moved: data.moved ?? false,
			mine
		}
	);
}

export function rememberHelperLink(cookies: Cookies, token: string): void {
	cookies.set(COOKIE, token, {
		path: '/listings',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: MAX_AGE
	});
}

const idIn = (cookies: Cookies, name: string): string | null => {
	const id = cookies.get(name);
	return id && UUID.test(id) ? id : null;
};
/** This browser's id, when it has answered an invite. */
export const guestOf = (cookies: Cookies) => idIn(cookies, GUEST);
/** This browser's id, when it has sent photos. */
export const senderOf = (cookies: Cookies) => idIn(cookies, PHOTOS);

export const rememberGuest = (cookies: Cookies, id: string) => remember(cookies, GUEST, id);
export const rememberSender = (cookies: Cookies, id: string) => remember(cookies, PHOTOS, id);

function remember(cookies: Cookies, name: string, id: string): void {
	cookies.set(name, id, {
		path: '/helpers',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: MAX_AGE
	});
}

/** What this browser has answered; null when it has not, or when it cannot be said. */
async function myAnswer(
	{ cookies, locals }: Pick<RequestEvent, 'cookies' | 'locals'>,
	token: string
): Promise<MoveAnswer | null> {
	const guest = guestOf(cookies);
	if (!guest) return null;
	const { data, error } = await locals.supabase.rpc('my_move_answer', {
		p_token: token,
		p_guest: guest
	});
	if (error) console.error('Reading a friend’s answer failed', error.code);
	return data ?? null;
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
