/**
 * What device and browser the member is on, and how Flyttapp gets onto its
 * home screen or dock there (spec 7.4: push needs the installed PWA on iOS).
 * Pure, so it is tested without a browser; `src/lib/push/` reads the live values.
 */

export type Os = 'ios' | 'android' | 'mac' | 'desktop';

/**
 * The browser engine family that decides how installing works. "inapp" is a
 * browser inside another app (Facebook, Instagram, Gmail, Google app), which
 * cannot install anything.
 */
export type Browser = 'safari' | 'chrome' | 'edge' | 'samsung' | 'firefox' | 'inapp' | 'other';

export type Platform = { os: Os; browser: Browser };

/** iPhone and iPad (iPadOS reports itself as a Mac with touch). */
export function isAppleMobile(userAgent: string, maxTouchPoints: number): boolean {
	return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export function detectPlatform(userAgent: string, maxTouchPoints: number): Platform {
	const ua = userAgent;
	const os: Os = isAppleMobile(ua, maxTouchPoints)
		? 'ios'
		: /Android/.test(ua)
			? 'android'
			: /Macintosh|Mac OS X/.test(ua)
				? 'mac'
				: 'desktop';

	let browser: Browser;
	if (/FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|Line\/|GSA\/|; wv\)/.test(ua)) {
		browser = 'inapp';
	} else if (/EdgiOS|EdgA|Edg\//.test(ua)) {
		browser = 'edge';
	} else if (/SamsungBrowser/.test(ua)) {
		browser = 'samsung';
	} else if (/FxiOS|Firefox\//.test(ua)) {
		browser = 'firefox';
	} else if (/CriOS|Chrome\/|Chromium\//.test(ua)) {
		browser = 'chrome';
	} else if (/Safari\//.test(ua) && /Version\//.test(ua)) {
		browser = 'safari';
	} else if (os === 'ios' && /AppleWebKit/.test(ua) && !/Safari\//.test(ua)) {
		// A web view inside some other iOS app (no "Safari/" token).
		browser = 'inapp';
	} else {
		browser = 'other';
	}
	return { os, browser };
}

/**
 * How this browser installs the app:
 * - "installed": running from the home screen or as an app window.
 * - "prompt": the browser offered its own install dialog (beforeinstallprompt).
 * - "ios-safari" / "ios-other": Share, then Add to Home Screen (iOS 16.4+ also
 *   lets Chrome, Edge and Firefox do this).
 * - "open-in-browser": an in-app browser; open the page in the real browser first.
 * - "android-menu" / "samsung-menu" / "firefox-android-menu": the browser menu.
 * - "mac-safari": File, Add to Dock.
 * - "desktop-menu": the install icon in Chrome's or Edge's address bar.
 * - "none": this browser cannot install web apps (e.g. Firefox on a computer);
 *   notifications still work in the browser.
 */
export type InstallMethod =
	| 'installed'
	| 'prompt'
	| 'ios-safari'
	| 'ios-other'
	| 'open-in-browser'
	| 'android-menu'
	| 'samsung-menu'
	| 'firefox-android-menu'
	| 'mac-safari'
	| 'desktop-menu'
	| 'none';

export function installMethod(
	platform: Platform,
	standalone: boolean,
	canPrompt: boolean
): InstallMethod {
	if (standalone) return 'installed';
	const { os, browser } = platform;
	if (browser === 'inapp') return 'open-in-browser';
	if (os === 'ios') return browser === 'safari' ? 'ios-safari' : 'ios-other';
	if (canPrompt) return 'prompt';
	if (os === 'android') {
		if (browser === 'samsung') return 'samsung-menu';
		if (browser === 'firefox') return 'firefox-android-menu';
		return 'android-menu';
	}
	if (os === 'mac' && browser === 'safari') return 'mac-safari';
	if (browser === 'chrome' || browser === 'edge') return 'desktop-menu';
	return 'none';
}

/** Phones and tablets, where the home screen matters most. */
export const isMobile = (platform: Platform): boolean =>
	platform.os === 'ios' || platform.os === 'android';

/**
 * Where to unblock notifications once the member said no, which differs per
 * platform: the iOS Settings app, Android's app or site settings, or the
 * browser's site settings on a computer.
 */
export type UnblockHelp =
	'ios' | 'android-installed' | 'android-browser' | 'mac-safari' | 'firefox' | 'desktop';

export function unblockHelp(platform: Platform, standalone: boolean): UnblockHelp {
	const { os, browser } = platform;
	if (os === 'ios') return 'ios';
	if (os === 'android') return standalone ? 'android-installed' : 'android-browser';
	if (os === 'mac' && browser === 'safari') return 'mac-safari';
	if (browser === 'firefox') return 'firefox';
	return 'desktop';
}
