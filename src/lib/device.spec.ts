import { describe, expect, it } from 'vitest';
import { detectPlatform, installMethod, isAppleMobile, unblockHelp } from './device.ts';

const UA = {
	iphoneSafari:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
	iphoneChrome:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.0.0 Mobile/15E148 Safari/604.1',
	iphoneFacebook:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/500.0.0.0]',
	iphoneWebView:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
	ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
	androidChrome:
		'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
	androidSamsung:
		'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
	androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:139.0) Gecko/139.0 Firefox/139.0',
	androidWebView:
		'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36',
	macSafari:
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
	macChrome:
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
	windowsEdge:
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
	windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:139.0) Gecko/20100101 Firefox/139.0'
};

describe('isAppleMobile', () => {
	it('recognises iPhone and iPad, including iPadOS posing as a Mac', () => {
		expect(isAppleMobile(UA.iphoneSafari, 5)).toBe(true);
		expect(isAppleMobile(UA.ipad, 5)).toBe(true);
		expect(isAppleMobile(UA.macSafari, 0)).toBe(false);
		expect(isAppleMobile(UA.androidChrome, 5)).toBe(false);
	});
});

describe('detectPlatform', () => {
	it('tells the systems and browsers apart', () => {
		expect(detectPlatform(UA.iphoneSafari, 5)).toEqual({ os: 'ios', browser: 'safari' });
		expect(detectPlatform(UA.iphoneChrome, 5)).toEqual({ os: 'ios', browser: 'chrome' });
		expect(detectPlatform(UA.ipad, 5)).toEqual({ os: 'ios', browser: 'safari' });
		expect(detectPlatform(UA.androidChrome, 5)).toEqual({ os: 'android', browser: 'chrome' });
		expect(detectPlatform(UA.androidSamsung, 5)).toEqual({ os: 'android', browser: 'samsung' });
		expect(detectPlatform(UA.androidFirefox, 5)).toEqual({ os: 'android', browser: 'firefox' });
		expect(detectPlatform(UA.macSafari, 0)).toEqual({ os: 'mac', browser: 'safari' });
		expect(detectPlatform(UA.macChrome, 0)).toEqual({ os: 'mac', browser: 'chrome' });
		expect(detectPlatform(UA.windowsEdge, 0)).toEqual({ os: 'desktop', browser: 'edge' });
		expect(detectPlatform(UA.windowsFirefox, 0)).toEqual({ os: 'desktop', browser: 'firefox' });
	});

	it('spots browsers inside other apps', () => {
		expect(detectPlatform(UA.iphoneFacebook, 5).browser).toBe('inapp');
		expect(detectPlatform(UA.iphoneWebView, 5).browser).toBe('inapp');
		expect(detectPlatform(UA.androidWebView, 5).browser).toBe('inapp');
	});
});

describe('installMethod', () => {
	const at = (ua: string, touch = 5) => detectPlatform(ua, touch);

	it('says when the app already runs installed', () => {
		expect(installMethod(at(UA.iphoneSafari), true, false)).toBe('installed');
		expect(installMethod(at(UA.androidChrome), true, true)).toBe('installed');
	});

	it('uses Add to Home Screen on iOS, whatever the browser offers', () => {
		expect(installMethod(at(UA.iphoneSafari), false, false)).toBe('ios-safari');
		expect(installMethod(at(UA.iphoneChrome), false, false)).toBe('ios-other');
		expect(installMethod(at(UA.iphoneFacebook), false, false)).toBe('open-in-browser');
	});

	it('prefers the browser dialog where there is one', () => {
		expect(installMethod(at(UA.androidChrome), false, true)).toBe('prompt');
		expect(installMethod(at(UA.windowsEdge, 0), false, true)).toBe('prompt');
	});

	it('falls back to the browser menu', () => {
		expect(installMethod(at(UA.androidChrome), false, false)).toBe('android-menu');
		expect(installMethod(at(UA.androidSamsung), false, false)).toBe('samsung-menu');
		expect(installMethod(at(UA.androidFirefox), false, false)).toBe('firefox-android-menu');
		expect(installMethod(at(UA.macSafari, 0), false, false)).toBe('mac-safari');
		expect(installMethod(at(UA.macChrome, 0), false, false)).toBe('desktop-menu');
		expect(installMethod(at(UA.windowsFirefox, 0), false, false)).toBe('none');
	});
});

describe('unblockHelp', () => {
	it('points to where each platform keeps the notification setting', () => {
		expect(unblockHelp(detectPlatform(UA.iphoneSafari, 5), true)).toBe('ios');
		expect(unblockHelp(detectPlatform(UA.androidChrome, 5), true)).toBe('android-installed');
		expect(unblockHelp(detectPlatform(UA.androidChrome, 5), false)).toBe('android-browser');
		expect(unblockHelp(detectPlatform(UA.macSafari, 0), false)).toBe('mac-safari');
		expect(unblockHelp(detectPlatform(UA.windowsFirefox, 0), false)).toBe('firefox');
		expect(unblockHelp(detectPlatform(UA.windowsEdge, 0), false)).toBe('desktop');
	});
});
