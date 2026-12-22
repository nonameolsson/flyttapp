// Draws the pictures iPhone shows while the installed app starts, one per screen
// size and look in src/lib/install/startup-images.ts, into static/startup, and
// the icon Android starts with (static/icons/icon-maskable-512.png):
//
//   node --experimental-strip-types scripts/startup-images/build.mjs
//
// The house key of the app's icon on the icon's own ground, darker when the phone
// is set to dark. On iPhone it stands over the header's amber rule. Android cuts
// its icon to a circle, which would leave a stump of the rule, so it has none
// there. The shapes are few and flat, so they are drawn here, pixel by pixel,
// without an image library.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import {
	STARTUP_LOOKS,
	STARTUP_SCREENS,
	startupImage,
	startupSize
} from '../../src/lib/install/startup-images.ts';
import { SHELL_COLORS } from '../../src/lib/theme/theme.ts';

const STATIC = new URL('../../static', import.meta.url);

// Lampljus, whatever scheme is chosen in the app: the icon that was tapped has it too.
const rgb = (hex) => hex.match(/[0-9a-f]{2}/g).map((part) => parseInt(part, 16));
const SHELL = rgb(SHELL_COLORS.lamp.light);
const SHELL_DARK = rgb(SHELL_COLORS.lamp.dark);
const MARK = [0xfb, 0xf3, 0xe6];
const LIGHT = [0xf2, 0xb8, 0x4b];
const RULE = [0xe0, 0xa4, 0x3c];

// In CSS pixels: the key's size, and where the rule runs.
const KEY_WIDTH = 152;
const RULE_HEIGHT = 4;
const RULE_GAP = 28;

// Android's icon, in its own pixels: the key fits the circle that is never cut.
const ICON = { size: 512, key: 302 };

// The icon's key, in the units of HouseKey.svelte, whose blade is longer.
const UNITS = { width: 28, height: 18 };
const HOUSE = [
	[1.5, 8.5],
	[7.5, 3],
	[13.5, 8.5],
	[13.5, 16],
	[1.5, 16]
];
const HOUSE_STROKE = 1.8;
const WINDOW = { x: 5.4, y: 9.2, width: 4.2, height: 3.6, stroke: 1.2 };
const BLADE = [
	{ x: 13.5, y: 10.6, width: 14, height: 1.8 },
	{ x: 22.5, y: 12, width: 1.8, height: 3.5 },
	{ x: 25.7, y: 12, width: 1.8, height: 2.5 }
];

const inside = (x, y, box, grow = 0) =>
	x >= box.x - grow &&
	x < box.x + box.width + grow &&
	y >= box.y - grow &&
	y < box.y + box.height + grow;

/** The distance from a point to the line between two others. */
function toLine(x, y, [ax, ay], [bx, by]) {
	const [dx, dy] = [bx - ax, by - ay];
	const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
	return Math.hypot(x - ax - along * dx, y - ay - along * dy);
}

/** The key's colour at a point in its own units; null beside it. */
function keyColor(x, y) {
	if (inside(x, y, WINDOW, -WINDOW.stroke / 2)) return LIGHT;
	if (inside(x, y, WINDOW, WINDOW.stroke / 2)) return MARK;
	if (BLADE.some((part) => inside(x, y, part))) return MARK;
	const walls = HOUSE.map((corner, i) => toLine(x, y, corner, HOUSE[(i + 1) % HOUSE.length]));
	return Math.min(...walls) <= HOUSE_STROKE / 2 ? MARK : null;
}

/** The key in the middle of the picture, all in the picture's own pixels. */
function draw({ width, height, keyWidth, shell, rule }) {
	const scale = keyWidth / UNITS.width;
	const keyHeight = UNITS.height * scale;
	const left = Math.round((width - keyWidth) / 2);
	const top = Math.round((height - keyHeight) / 2 - (rule?.gap ?? 0));
	const ruleTop = rule ? Math.round(top + keyHeight + rule.gap) : height;
	const ruleEnd = ruleTop + (rule?.height ?? 0);
	const SAMPLES = 4;

	// One filter byte, then three bytes per pixel.
	const row = width * 3 + 1;
	const pixels = Buffer.alloc(row * height);
	for (let y = 0; y < height; y++) {
		const inKey = y >= top && y < top + keyHeight;
		const ground = y >= ruleTop && y < ruleEnd ? RULE : shell;
		pixels.fill(Buffer.from(ground), y * row + 1, (y + 1) * row);
		if (!inKey) continue;
		for (let x = left; x < width - left; x++) {
			const sum = [0, 0, 0];
			for (let i = 0; i < SAMPLES * SAMPLES; i++) {
				const sx = x + ((i % SAMPLES) + 0.5) / SAMPLES;
				const sy = y + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES;
				const sample = keyColor((sx - left) / scale, (sy - top) / scale) ?? ground;
				for (let c = 0; c < 3; c++) sum[c] += sample[c];
			}
			const color = sum.map((value) => Math.round(value / (SAMPLES * SAMPLES)));
			pixels.set(color, y * row + 1 + x * 3);
		}
	}
	return png(width, height, pixels);
}

function chunk(type, data) {
	const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
	const out = Buffer.alloc(body.length + 8);
	out.writeUInt32BE(data.length, 0);
	body.copy(out, 4);
	out.writeUInt32BE(crc32(body), body.length + 4);
	return out;
}

function png(width, height, pixels) {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8); // 8 bits a channel, RGB
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(pixels, { level: 9 })),
		chunk('IEND', Buffer.alloc(0))
	]);
}

const folder = new URL(`${STATIC}/startup/`);
mkdirSync(folder, { recursive: true });
for (const old of readdirSync(folder)) if (old.endsWith('.png')) rmSync(new URL(old, folder));

function write(path, picture) {
	const data = draw(picture);
	writeFileSync(new URL(`${STATIC}${path}`), data);
	console.log(`${path} ${data.length} bytes`);
}

for (const screen of STARTUP_SCREENS)
	for (const look of STARTUP_LOOKS)
		write(startupImage(screen, look), {
			...startupSize(screen, look),
			keyWidth: KEY_WIDTH * screen.ratio,
			shell: look.dark ? SHELL_DARK : SHELL,
			rule: { gap: RULE_GAP * screen.ratio, height: RULE_HEIGHT * screen.ratio }
		});

write('/icons/icon-maskable-512.png', {
	width: ICON.size,
	height: ICON.size,
	keyWidth: ICON.key,
	shell: SHELL
});
