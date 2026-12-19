import type { InstallMethod, UnblockHelp } from '#lib/device.ts';
import { m } from '#lib/paraglide/messages.js';

export type GlyphName =
	| 'share'
	| 'more'
	| 'kebab'
	| 'menu'
	| 'add-home'
	| 'toggle'
	| 'install'
	| 'site'
	| 'settings'
	| 'open';

/** One step of a how-to: the button to look for (or the app icon) and what to do. */
export type Step = { glyph: GlyphName | 'app'; text: () => string };

/** Hand-held steps for browsers that install from their own menus. */
export function installSteps(method: InstallMethod): Step[] {
	switch (method) {
		case 'ios-safari':
			return [
				{ glyph: 'share', text: () => m.install_ios_share() },
				{ glyph: 'add-home', text: () => m.install_ios_add() },
				{ glyph: 'toggle', text: () => m.install_ios_confirm() },
				{ glyph: 'app', text: () => m.install_ios_open() }
			];
		case 'ios-other':
			return [
				{ glyph: 'share', text: () => m.install_ios_other_share() },
				{ glyph: 'add-home', text: () => m.install_ios_add() },
				{ glyph: 'toggle', text: () => m.install_ios_confirm() },
				{ glyph: 'app', text: () => m.install_ios_open() }
			];
		case 'android-menu':
			return [
				{ glyph: 'kebab', text: () => m.install_android_menu() },
				{ glyph: 'add-home', text: () => m.install_android_add() },
				{ glyph: 'app', text: () => m.install_android_open() }
			];
		case 'samsung-menu':
			return [
				{ glyph: 'menu', text: () => m.install_samsung_menu() },
				{ glyph: 'add-home', text: () => m.install_samsung_add() },
				{ glyph: 'app', text: () => m.install_android_open() }
			];
		case 'firefox-android-menu':
			return [
				{ glyph: 'kebab', text: () => m.install_firefox_menu() },
				{ glyph: 'add-home', text: () => m.install_firefox_add() },
				{ glyph: 'app', text: () => m.install_android_open() }
			];
		case 'mac-safari':
			return [{ glyph: 'add-home', text: () => m.install_mac_safari() }];
		case 'desktop-menu':
			return [
				{ glyph: 'install', text: () => m.install_desktop_icon() },
				{ glyph: 'kebab', text: () => m.install_desktop_menu() }
			];
		case 'open-in-browser':
			return [{ glyph: 'open', text: () => m.install_inapp() }];
		default:
			return [];
	}
}

/** Where to allow notifications again after they were blocked. */
export function unblockSteps(help: UnblockHelp): Step[] {
	switch (help) {
		case 'ios':
			return [{ glyph: 'settings', text: () => m.push_unblock_ios() }];
		case 'android-installed':
			return [{ glyph: 'app', text: () => m.push_unblock_android_installed() }];
		case 'android-browser':
			return [{ glyph: 'site', text: () => m.push_unblock_android_browser() }];
		case 'mac-safari':
			return [{ glyph: 'settings', text: () => m.push_unblock_mac_safari() }];
		case 'firefox':
			return [{ glyph: 'site', text: () => m.push_unblock_firefox() }];
		case 'desktop':
			return [{ glyph: 'site', text: () => m.push_unblock_desktop() }];
	}
}
