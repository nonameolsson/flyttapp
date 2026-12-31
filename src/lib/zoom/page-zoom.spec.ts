import { describe, expect, it } from 'vitest';
import { isEnlarged } from './page-zoom.ts';

describe('isEnlarged', () => {
	it('is true once the page is visibly larger than its own size', () => {
		expect(isEnlarged(1.5)).toBe(true);
	});

	it('is false at the page’s own size, also with a rounding error', () => {
		expect(isEnlarged(1)).toBe(false);
		expect(isEnlarged(1.0004)).toBe(false);
	});

	it('is false in a browser that does not tell', () => {
		expect(isEnlarged(undefined)).toBe(false);
	});
});
