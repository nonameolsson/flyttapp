/**
 * Headers for share-link responses (spec 7.5, 10): never cached, never
 * indexed, and the token is not passed on to other sites as a referrer.
 */
export const SHARED_HEADERS = {
	'cache-control': 'private, no-store',
	'x-robots-tag': 'noindex, nofollow',
	'referrer-policy': 'no-referrer'
} as const;
