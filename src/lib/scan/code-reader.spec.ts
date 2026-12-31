import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { readingSize } from './code-reader.ts';

describe('readingSize', () => {
	it('makes a large picture smaller and leaves a small one', () => {
		expect(readingSize(1280, 720)).toEqual({ width: 720, height: 405 });
		expect(readingSize(720, 1280)).toEqual({ width: 405, height: 720 });
		expect(readingSize(640, 480)).toEqual({ width: 640, height: 480 });
		expect(readingSize(0, 0)).toEqual({ width: 0, height: 0 });
	});
});

describe('jsQR', () => {
	it('reads the codes the labels have', () => {
		const text =
			'https://flyttapp.example/listings/00000000-0000-4000-8000-000000000001/move/boxes?box=12';
		const { data, size } = encode(text, { ecc: 'M', border: 4 });
		const scale = 4;
		const wide = size * scale;
		const pixels = new Uint8ClampedArray(wide * wide * 4).fill(255);
		for (let y = 0; y < wide; y += 1)
			for (let x = 0; x < wide; x += 1)
				if (data[Math.floor(y / scale)][Math.floor(x / scale)])
					pixels.fill(0, (y * wide + x) * 4, (y * wide + x) * 4 + 3);
		expect(jsQR(pixels, wide, wide)?.data).toBe(text);
	});
});
