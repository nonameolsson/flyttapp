import { readdirSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SHELL_COLORS } from '#lib/theme/theme.ts';
import { STARTUP_SCREENS, startupImage, startupLinks, startupMedia } from './startup-images.ts';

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

	it('are all linked from the page', () => {
		expect(readFileSync('src/app.html', 'utf8')).toContain('%startup.images%');
		expect(startupLinks().match(/<link /g)).toHaveLength(STARTUP_SCREENS.length);
	});

	it.each(STARTUP_SCREENS)('stands on the header colour at $width x $height @$ratio', (screen) => {
		const png = readFileSync(`static${startupImage(screen)}`);
		// The script writes one IDAT chunk after the 33 bytes of signature and
		// header: 8 bytes of its own, then rows with a filter byte before the pixels.
		const pixels = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
		expect(`#${pixels.subarray(1, 4).toString('hex')}`).toBe(SHELL_COLORS.lamp.light);
	});

	it('starts Android on the same ground', () => {
		const manifest = JSON.parse(readFileSync('static/manifest.webmanifest', 'utf8')) as {
			background_color: string;
		};
		expect(manifest.background_color).toBe(SHELL_COLORS.lamp.light);
	});
});
