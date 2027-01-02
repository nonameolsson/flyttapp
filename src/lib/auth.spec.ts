import { describe, expect, it } from 'vitest';
import { asksForData, isPublicPath, safeRedirectPath } from './auth';

describe('isPublicPath', () => {
	it('allows the sign-in pages', () => {
		expect(isPublicPath('/login')).toBe(true);
		expect(isPublicPath('/auth/confirm')).toBe(true);
		expect(isPublicPath('/signup')).toBe(true);
		expect(isPublicPath('/privacy')).toBe(true);
		expect(isPublicPath('/offline')).toBe(true);
		expect(isPublicPath('/slow')).toBe(true);
		expect(isPublicPath('/welcome')).toBe(true);
		expect(isPublicPath('/welcome/towns')).toBe(true);
	});

	it('lets landlords open share links, but not the finance pages', () => {
		expect(isPublicPath('/s/0123abcd')).toBe(true);
		expect(isPublicPath('/homes/0123abcd')).toBe(true);
		expect(isPublicPath('/3d/0123abcd')).toBe(true);
		expect(isPublicPath('/memories/0123abcd')).toBe(true);
		expect(isPublicPath('/helpers/0123abcd')).toBe(true);
		expect(isPublicPath('/shortlists')).toBe(false);
		expect(isPublicPath('/s/0123abcd/summary.pdf')).toBe(true);
		expect(isPublicPath('/finances')).toBe(false);
		expect(isPublicPath('/finances/summary.pdf')).toBe(false);
		expect(isPublicPath('/settings')).toBe(false);
	});

	it('protects everything else', () => {
		expect(isPublicPath('/')).toBe(false);
		expect(isPublicPath('/settings')).toBe(false);
		expect(isPublicPath('/loginx')).toBe(false);
	});
});

describe('safeRedirectPath', () => {
	it('keeps paths inside the app', () => {
		expect(safeRedirectPath('/household')).toBe('/household');
	});

	it('refuses other sites and empty values', () => {
		expect(safeRedirectPath('https://example.com')).toBe('/');
		expect(safeRedirectPath('//example.com')).toBe('/');
		expect(safeRedirectPath('/\\example.com')).toBe('/');
		expect(safeRedirectPath(null)).toBe('/');
	});
});

describe('asksForData', () => {
	const asks = (headers: Record<string, string>) =>
		asksForData(new Request('https://example.com/x', { method: 'POST', headers }));
	it('knows a queue from a form and a page', () => {
		expect(asks({ accept: 'application/json' })).toBe(true);
		expect(asks({ accept: 'application/json', 'x-sveltekit-action': 'true' })).toBe(false);
		expect(asks({ accept: 'text/html,*/*' })).toBe(false);
		expect(asks({})).toBe(false);
	});
});
