/**
 * Paths anyone may open without signing in. Everything else needs a session.
 * /api/fetch-listings checks its own secret instead.
 */
const PUBLIC_PATHS = [
	'/login',
	'/auth/confirm',
	'/manifest.webmanifest',
	'/service-worker.js',
	'/api/fetch-listings'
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
