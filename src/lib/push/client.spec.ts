import { describe, expect, it } from 'vitest';
import { answered, keyBytes } from './client.ts';

describe('answered', () => {
	it('gives the answer when there is one', async () => {
		await expect(answered(Promise.resolve('on'), 50)).resolves.toBe('on');
	});

	it('gives up on a browser that never answers', async () => {
		await expect(answered(new Promise(() => {}), 5)).rejects.toThrow('No answer');
	});
});

describe('keyBytes', () => {
	it('decodes base64url without padding', () => {
		expect([...keyBytes('-_8')]).toEqual([0xfb, 0xff]);
		expect([...keyBytes('AQID')]).toEqual([1, 2, 3]);
	});
});
