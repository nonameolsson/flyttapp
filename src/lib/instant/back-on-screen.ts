import { reloadPage } from './instant.ts';

const OLD_MS = 5 * 60_000;

/**
 * For a page that says "today" or "in 3 days": its data is asked for again
 * when the app comes back on screen after a while, and when the day turns
 * while it is open. Call from `onMount`.
 */
export function freshOnReturn(): () => void {
	const day = () => new Date().toDateString();
	let at = Date.now();
	let loadedOn = day();
	const look = () => {
		if (document.visibilityState !== 'visible') return;
		if (Date.now() - at < OLD_MS && loadedOn === day()) return;
		at = Date.now();
		loadedOn = day();
		void reloadPage();
	};
	const midnight = setInterval(() => loadedOn !== day() && look(), 60_000);
	document.addEventListener('visibilitychange', look);
	return () => {
		clearInterval(midnight);
		document.removeEventListener('visibilitychange', look);
	};
}
