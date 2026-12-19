/**
 * The live install state of this browser: the platform, whether the app runs
 * installed, and the browser's own install dialog when it offers one
 * (`beforeinstallprompt`, Chrome, Edge and Samsung Internet). The event can
 * fire before the app starts, so `src/app.html` keeps it on `window` until
 * this module picks it up.
 */
import { browser } from '$app/env';
import { detectPlatform, installMethod, type Platform } from '#lib/device.ts';

type InstallPromptEvent = Event & {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

declare global {
	interface Window {
		__installPrompt?: InstallPromptEvent | null;
	}
}

/** True when the page runs as the installed app (home screen, dock or app window). */
export function isStandalone(): boolean {
	if (!browser) return false;
	return (
		['standalone', 'minimal-ui', 'window-controls-overlay'].some(
			(mode) => window.matchMedia(`(display-mode: ${mode})`).matches
		) || (navigator as Navigator & { standalone?: boolean }).standalone === true
	);
}

class Install {
	/** Unknown until the browser has been read (null during server rendering). */
	platform = $state<Platform | null>(null);
	standalone = $state(false);
	/** Set once the member installed the app from this tab. */
	installed = $state(false);
	#prompt = $state<InstallPromptEvent | null>(null);

	constructor() {
		if (!browser) return;
		this.platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
		this.standalone = isStandalone();
		this.#prompt = window.__installPrompt ?? null;
		window.addEventListener('beforeinstallprompt', (event) => {
			event.preventDefault();
			this.#prompt = event as InstallPromptEvent;
		});
		window.addEventListener('appinstalled', () => {
			this.installed = true;
			this.#prompt = null;
			window.__installPrompt = null;
		});
		window.matchMedia('(display-mode: standalone)').addEventListener('change', () => {
			this.standalone = isStandalone();
		});
	}

	get canPrompt(): boolean {
		return this.#prompt !== null;
	}

	get method() {
		if (!this.platform) return null;
		return installMethod(this.platform, this.standalone, this.canPrompt);
	}

	/** Opens the browser's install dialog. True when the member accepted. */
	async prompt(): Promise<boolean> {
		const event = this.#prompt;
		if (!event) return false;
		// The event can be used once; the browser fires a new one if it may ask again.
		this.#prompt = null;
		window.__installPrompt = null;
		await event.prompt();
		const { outcome } = await event.userChoice;
		if (outcome === 'accepted') this.installed = true;
		return outcome === 'accepted';
	}
}

export const install = new Install();
