import { describe, expect, it, vi } from 'vitest';
import { helperPathFor, signInPath } from './helper-link.ts';

const HOME = 'bbbbbbbb-0000-4000-8000-000000000001';
const TOKEN = 'a'.repeat(64);

function scan(
	path: string,
	{ token = TOKEN, answer = {} }: { token?: string; answer?: object | null } = {}
) {
	const rpc = vi.fn(() => Promise.resolve({ data: answer, error: null }));
	const event = {
		cookies: { get: () => token },
		locals: { supabase: { rpc } },
		url: new URL(path, 'https://flyttapp.example')
	} as unknown as Parameters<typeof helperPathFor>[0];
	return { rpc, path: helperPathFor(event) };
}

describe('a label scanned by a helper', () => {
	it('leads to the box on their page, without counting it twice', async () => {
		const { rpc, path } = scan(`/listings/${HOME}/move/boxes?box=12`);
		expect(await path).toBe(`/helpers/${TOKEN}?box=12&label`);
		expect(rpc).toHaveBeenCalledWith('shared_helper_page', {
			p_token: TOKEN,
			p_log: false,
			p_listing_id: HOME
		});
	});

	it('leads to sign-in when the link has ended or is about another home', async () => {
		expect(await scan(`/listings/${HOME}/move/boxes?box=12`, { answer: null }).path).toBeNull();
	});

	it('asks nothing without a link, a box or the boxes’ page', async () => {
		for (const { rpc, path } of [
			scan(`/listings/${HOME}/move/boxes?box=12`, { token: '' }),
			scan(`/listings/${HOME}/move/boxes`),
			scan(`/listings/${HOME}/move/boxes?box=//evil.example`),
			scan(`/listings/${HOME}?box=12`)
		]) {
			expect(await path).toBeNull();
			expect(rpc).not.toHaveBeenCalled();
		}
	});

	it('has a sign-in page that knows a label led there', () => {
		const at = (path: string) => signInPath(new URL(path, 'https://flyttapp.example'));
		expect(at(`/listings/${HOME}/move/boxes?box=12`)).toBe('/login?label');
		expect(at(`/listings/${HOME}/move/boxes`)).toBe('/login');
		expect(at('/us')).toBe('/login');
	});
});
