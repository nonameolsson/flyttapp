// The picture iPhone shows while the installed app starts (spec 9). iPhone has
// no splash screen of its own making: without a picture of exactly its screen's
// size it shows a white page until the first page has come. Android draws its own
// from the manifest's background_color and icon.
//
// The pictures are in static/startup, drawn by scripts/startup-images/build.mjs.
// A new iPhone size is a line here and a run of that script.

export type StartupScreen = { width: number; height: number; ratio: number };

/**
 * iPhone screens, upright, in CSS pixels, from the smallest. With Larger Text
 * under Display Zoom an iPhone says that it is a smaller one.
 */
export const STARTUP_SCREENS: StartupScreen[] = [
	{ width: 320, height: 568, ratio: 2 }, // SE and 8 with Larger Text
	{ width: 320, height: 693, ratio: 3 }, // the 5.4 to 6.3 inch ones with Larger Text
	{ width: 375, height: 667, ratio: 2 }, // SE (2nd and 3rd), 8
	{ width: 375, height: 812, ratio: 2 }, // XR and 11 with Larger Text
	{ width: 375, height: 812, ratio: 3 }, // 12 mini, 13 mini, X, XS, 11 Pro; the largest with Larger Text
	{ width: 390, height: 844, ratio: 3 }, // 12, 13, 14, 16e, 17e
	{ width: 393, height: 852, ratio: 3 }, // 14 Pro, 15, 15 Pro, 16
	{ width: 402, height: 874, ratio: 3 }, // 16 Pro, 17, 17 Pro, 18 Pro
	{ width: 414, height: 896, ratio: 2 }, // XR, 11
	{ width: 414, height: 896, ratio: 3 }, // XS Max, 11 Pro Max
	{ width: 420, height: 912, ratio: 3 }, // Air
	{ width: 428, height: 926, ratio: 3 }, // 12 Pro Max, 13 Pro Max, 14 Plus
	{ width: 430, height: 932, ratio: 3 }, // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
	{ width: 440, height: 956, ratio: 3 }, // 16 Pro Max, 17 Pro Max, 18 Pro Max
	{ width: 466, height: 678, ratio: 3 }, // Duo, closed
	{ width: 669, height: 951, ratio: 3 } // Duo, open
];

/** How the phone is held, and whether it is set to dark. */
export type StartupLook = { sideways: boolean; dark: boolean };

/** Every way an iPhone can start; each screen has a picture for each. */
export const STARTUP_LOOKS: StartupLook[] = [
	{ sideways: false, dark: false },
	{ sideways: false, dark: true },
	{ sideways: true, dark: false },
	{ sideways: true, dark: true }
];

/** The picture's own size, in the screen's own pixels. */
export function startupSize({ width, height, ratio }: StartupScreen, { sideways }: StartupLook) {
	const [across, down] = sideways ? [height, width] : [width, height];
	return { width: across * ratio, height: down * ratio };
}

/** The picture's address, named by its size. */
export function startupImage(screen: StartupScreen, look: StartupLook): string {
	const { width, height } = startupSize(screen, look);
	return `/startup/${width}x${height}${look.dark ? '-dark' : ''}.png`;
}

/**
 * When a picture is for this phone: iPhone uses it only when all of this is
 * true. Its device-width is the upright one however it is held.
 */
export const startupMedia = (
	{ width, height, ratio }: StartupScreen,
	{ sideways, dark }: StartupLook
): string =>
	`(device-width: ${width}px) and (device-height: ${height}px)` +
	` and (-webkit-device-pixel-ratio: ${ratio})` +
	` and (orientation: ${sideways ? 'landscape' : 'portrait'})` +
	` and (prefers-color-scheme: ${dark ? 'dark' : 'light'})`;

/**
 * The links that go in every page's head (src/app.html). Written by the server
 * (hooks.server.ts), so the browser needs no code for them.
 */
export const startupLinks = (): string =>
	STARTUP_SCREENS.flatMap((screen) =>
		STARTUP_LOOKS.map(
			(look) =>
				`<link rel="apple-touch-startup-image" media="${startupMedia(screen, look)}" href="${startupImage(screen, look)}" />`
		)
	).join('');
