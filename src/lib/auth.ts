/** Pages a household shares by link, each below its token. */
export const LINK_PATHS = ['/s', '/homes', '/3d', '/helpers'] as const;

/**
 * Paths anyone may open without signing in. Everything else needs a session.
 * /api/fetch-listings and /api/autofill (spec 7.20) check their own secret instead, and /s/<token> (a
 * landlord summary share link, spec 7.5), /homes/<token> (a shared list of
 * homes, spec 7.3), /3d/<token> (a home in 3D, spec 7.21) and /helpers/<token>
 * (where the moving boxes go, spec 7.19) show only what the token allows.
 * /welcome is the public page (spec 7.22).
 */
const PUBLIC_PATHS = [
	'/welcome',
	'/login',
	'/signup',
	'/privacy',
	'/offline',
	'/slow',
	'/auth/confirm',
	'/manifest.webmanifest',
	'/service-worker.js',
	'/api/fetch-listings',
	'/api/autofill',
	...LINK_PATHS
];

export function isPublicPath(pathname: string): boolean {
	return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/** Only allow redirects to paths inside the app, never to another site. */
export function safeRedirectPath(next: string | null | undefined): string {
	if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
		return '/';
	}
	return next;
}
