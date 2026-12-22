import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STARTUP_SCREENS, startupImage, startupMedia } from './startup-images.ts';

const FOLDER = 'static/startup';

describe('startup images', () => {
	it.each(STARTUP_SCREENS)('has a picture of exactly $width x $height @$ratio', (screen) => {
		const png = readFileSync(`static${startupImage(screen)}`);
		// Width and height stand first in a PNG's header. iPhone skips any other size.
		expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([
			screen.width * screen.ratio,
			screen.height * screen.ratio
		]);
	});

	it('has no picture without a screen', () => {
		const used = STARTUP_SCREENS.map((screen) => startupImage(screen).split('/').at(-1));
		expect(readdirSync(FOLDER).sort()).toEqual(used.sort());
	});

	it('asks for each screen once', () => {
		expect(new Set(STARTUP_SCREENS.map(startupMedia)).size).toBe(STARTUP_SCREENS.length);
	});

	it('starts Android on the same ground as the icon', () => {
		const manifest = JSON.parse(readFileSync('static/manifest.webmanifest', 'utf8')) as {
			background_color: string;
		};
		expect(manifest.background_color).toBe('#3a2a22');
	});
});
