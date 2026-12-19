import { describe, expect, it } from 'vitest';
import { isAppleMobile, keyBytes } from './client.ts';

describe('isAppleMobile', () => {
	it('recognises iPhone and iPad, including iPadOS posing as a Mac', () => {
		expect(isAppleMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true);
		expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
		expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
		expect(isAppleMobile('Mozilla/5.0 (Linux; Android 15)', 5)).toBe(false);
	});
});

describe('keyBytes', () => {
	it('decodes base64url without padding', () => {
		expect([...keyBytes('-_8')]).toEqual([0xfb, 0xff]);
		expect([...keyBytes('AQID')]).toEqual([1, 2, 3]);
	});
});
