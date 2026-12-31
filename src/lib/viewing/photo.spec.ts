import { describe, expect, it } from 'vitest';
import { fitWithin, isJpeg, isPhotoId } from './photo.ts';

describe('fitWithin', () => {
	it('keeps the shape with the longest side at the limit', () => {
		expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
		expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
	});

	it('never enlarges, and never comes to nothing', () => {
		expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
		expect(fitWithin(10_000, 2)).toEqual({ width: 1600, height: 1 });
	});
});

describe('what the server accepts', () => {
	it('knows a JPEG by its first bytes', () => {
		expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
		expect(isJpeg(new TextEncoder().encode('<svg></svg>'))).toBe(false);
		expect(isJpeg(new Uint8Array())).toBe(false);
	});

	it('takes only ids the browser makes', () => {
		expect(isPhotoId('0f8fad5b-d9cb-469f-a165-70867728950e')).toBe(true);
		expect(isPhotoId('../other/photo')).toBe(false);
	});
});
