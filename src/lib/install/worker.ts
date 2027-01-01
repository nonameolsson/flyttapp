/**
 * When the service worker is installed, which makes the phone download the whole
 * app (spec 9). Not on the pages that a link opens for someone without an account:
 * they read one page, often on mobile data. A member's browser has it from the app.
 */
import { LINK_PATHS } from '#lib/auth.ts';

/** Whether whoever opens this address may want the app itself. */
export const keepsApp = (pathname: string): boolean =>
	!LINK_PATHS.some((path) => pathname.startsWith(`${path}/`));

let registered = false;

/** Registers it once, after the page itself has loaded. */
export function registerWorker(): void {
	if (registered || !('serviceWorker' in navigator)) return;
	registered = true;
	const register = () =>
		void navigator.serviceWorker
			.register('/service-worker.js', { type: 'module' })
			.catch((error: unknown) => console.error('The service worker was not registered', error));
	if (document.readyState === 'complete') register();
	else addEventListener('load', register, { once: true });
}
