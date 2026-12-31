import { describe, expect, it } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { rememberReturnPath, takeReturnPath } from './return-path.ts';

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
		rememberReturnPath(cookies, url);
		expect(takeReturnPath(cookies)).toBe(`${url.pathname}${url.search}`);
		expect(takeReturnPath(cookies)).toBe('/');
	});

	it('brings a home from a shared link back, without its query', () => {
		const { cookies } = jar();
		const home = '/listings/bbbbbbbb-0000-4000-8000-000000000001';
		rememberReturnPath(cookies, at(`${home}?next=https://evil.example`));
		expect(takeReturnPath(cookies)).toBe(home);
		expect(takeReturnPath(cookies)).toBe('/');
	});

	it('brings the box on a scanned label back', () => {
		const { cookies } = jar();
		const boxes = '/listings/bbbbbbbb-0000-4000-8000-000000000001/move/boxes';
		rememberReturnPath(cookies, at(`${boxes}?box=12&next=https://evil.example`));
		expect(takeReturnPath(cookies)).toBe(`${boxes}?box=12`);
		rememberReturnPath(cookies, at(`${boxes}?box=//evil.example`));
		expect(takeReturnPath(cookies)).toBe(boxes);
	});

	it('brings back the pages the furniture plan is printed from', () => {
		const { cookies } = jar();
		for (const under of ['furniture', 'move']) {
			const page = `/listings/bbbbbbbb-0000-4000-8000-000000000001/${under}`;
			rememberReturnPath(cookies, at(page));
			expect(takeReturnPath(cookies)).toBe(page);
		}
	});

	it('remembers no other page of a home', () => {
		const { cookies, store } = jar();
		rememberReturnPath(cookies, at('/listings/ask'));
		rememberReturnPath(cookies, at('/listings/bbbbbbbb-0000-4000-8000-000000000001/viewing.ics'));
		expect(store.size).toBe(0);
	});

	it('remembers nothing for other pages or an empty share', () => {
		const { cookies, store } = jar();
		rememberReturnPath(cookies, at('/finances?text=hej'));
		rememberReturnPath(cookies, at('/listings/new'));
		expect(store.size).toBe(0);
	});

	it('never sets a cookie too long for the browser', () => {
		const { cookies, store } = jar();
		const noise = Array.from({ length: 9000 }, (_, i) => ((i * 7919) % 9973).toString(36)).join('');
		rememberReturnPath(cookies, at(`/listings/new?text=${noise}`));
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
