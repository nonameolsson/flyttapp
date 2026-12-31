import { describe, expect, it } from 'vitest';
import { fitWithin, isJpeg, signPrompt } from './sign.ts';

describe('fitWithin', () => {
	it('shrinks the longest side to the limit and keeps the proportions', () => {
		expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
		expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
	});

	it('never enlarges, and never rounds a side away', () => {
		expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
		expect(fitWithin(10000, 1)).toEqual({ width: 1600, height: 1 });
	});
});

describe('isJpeg', () => {
	it('looks at the bytes', () => {
		expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
		expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
		expect(isJpeg(new Uint8Array())).toBe(false);
	});
});

describe('signPrompt', () => {
	it('sends the photo and the date, nothing else', () => {
		const photo = new Uint8Array([0xff, 0xd8, 0xff]);
		expect(signPrompt(photo, '2026-12-22')).toEqual([
			{
				role: 'user',
				content: [
					{ type: 'file', data: photo, mediaType: 'image/jpeg' },
					{ type: 'text', text: 'Today is 2026-12-22.' }
				]
			}
		]);
	});
});
