import { readdirSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SHELL_COLORS } from '#lib/theme/theme.ts';
import {
	STARTUP_LOOKS,
	STARTUP_SCREENS,
	startupImage,
	startupLinks,
	startupMedia
} from './startup-images.ts';

const FOLDER = 'static/startup';

/** Every picture: a screen, how it is held, and light or dark. */
const PICTURES = STARTUP_SCREENS.flatMap((screen) =>
	STARTUP_LOOKS.map((look) => ({
		file: startupImage(screen, look),
		media: startupMedia(screen, look),
		screen,
		look
	}))
);

/** The first pixel of a PNG written by scripts/startup-images/build.mjs. */
function ground(path: string): string {
	const png = readFileSync(path);
	// The script writes one IDAT chunk after the 33 bytes of signature and
	// header: 8 bytes of its own, then rows with a filter byte before the pixels.
	const pixels = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
	return `#${pixels.subarray(1, 4).toString('hex')}`;
}

describe('startup images', () => {
	it.each(PICTURES)('$file has exactly its screen size', ({ file, screen, look }) => {
		const png = readFileSync(`static${file}`);
		const size = [screen.width * screen.ratio, screen.height * screen.ratio];
		// Width and height stand first in a PNG's header. iPhone skips any other size.
		expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(
			look.sideways ? size.reverse() : size
		);
	});

	it.each(PICTURES)('$file stands on the header colour', ({ file, look }) => {
		expect(ground(`static${file}`)).toBe(SHELL_COLORS.lamp[look.dark ? 'dark' : 'light']);
	});

	it('has no picture without a screen', () => {
		const used = PICTURES.map(({ file }) => file.split('/').at(-1));
		expect(readdirSync(FOLDER).sort()).toEqual(used.sort());
	});

	it('asks for each picture once', () => {
		expect(new Set(PICTURES.map(({ media }) => media)).size).toBe(PICTURES.length);
	});

	it('are all linked from the page', () => {
		expect(readFileSync('src/app.html', 'utf8')).toContain('%startup.images%');
		expect(startupLinks().match(/<link /g)).toHaveLength(PICTURES.length);
	});

	it('starts Android on the same ground, its icon included', () => {
		const manifest = JSON.parse(readFileSync('static/manifest.webmanifest', 'utf8')) as {
			background_color: string;
		};
		expect(manifest.background_color).toBe(SHELL_COLORS.lamp.light);
		expect(ground('static/icons/icon-maskable-512.png')).toBe(SHELL_COLORS.lamp.light);
	});
});
