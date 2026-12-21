import { describe, expect, it } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { rememberSharedListing, takeReturnPath } from './return-path.ts';

function jar() {
	const store = new Map<string, string>();
	const cookies = {
		get: (name: string) => store.get(name),
		set: (name: string, value: string) => void store.set(name, value),
		delete: (name: string) => void store.delete(name)
	} as unknown as Cookies;
	return { cookies, store };
}

const at = (path: string) => new URL(path, 'https://flyttapp.example');

describe('the return path', () => {
	it('brings a shared listing back once', () => {
		const { cookies } = jar();
		const text = 'Fin trea på Ågatan, 8 500 kr & balkong. '.repeat(40);
		const url = at(`/listings/new?text=${encodeURIComponent(text)}`);
		rememberSharedListing(cookies, url);
		expect(takeReturnPath(cookies)).toBe(`${url.pathname}${url.search}`);
		expect(takeReturnPath(cookies)).toBe('/');
	});

	it('remembers nothing for other pages or an empty share', () => {
		const { cookies, store } = jar();
		rememberSharedListing(cookies, at('/finances?text=hej'));
		rememberSharedListing(cookies, at('/listings/new'));
		expect(store.size).toBe(0);
	});

	it('never sets a cookie too long for the browser', () => {
		const { cookies, store } = jar();
		const noise = Array.from({ length: 9000 }, (_, i) => ((i * 7919) % 9973).toString(36)).join('');
		rememberSharedListing(cookies, at(`/listings/new?text=${noise}`));
		expect(store.size).toBe(0);
	});

	it('goes to the feed for a cookie that is not ours or leaves the app', async () => {
		const { deflateRawSync } = await import('node:zlib');
		const { cookies, store } = jar();
		store.set('return_to', 'nonsense');
		expect(takeReturnPath(cookies)).toBe('/');
		store.set('return_to', deflateRawSync('//evil.example').toString('base64url'));
		expect(takeReturnPath(cookies)).toBe('/');
	});
});
