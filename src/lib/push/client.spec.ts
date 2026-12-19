import { describe, expect, it } from 'vitest';
import { keyBytes } from './client.ts';

describe('keyBytes', () => {
	it('decodes base64url without padding', () => {
		expect([...keyBytes('-_8')]).toEqual([0xfb, 0xff]);
		expect([...keyBytes('AQID')]).toEqual([1, 2, 3]);
	});
});
