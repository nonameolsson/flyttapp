import { describe, expect, it } from 'vitest';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { shareableAd, shareText } from './share.ts';

const home = {
	address: 'Exempelgatan 12',
	title: 'Ljus trea',
	area: 'Exempelstad',
	type: 'apartment' as const,
	rooms: 2.5,
	size_m2: 58,
	rent_sek: 7600,
	closes_at: '2026-12-28'
};
const now = new Date('2026-12-22T09:00:00Z');
const textOf = (listing: Parameters<typeof shareText>[0]) =>
	shareText(listing, 'Europe/Stockholm', now).replace(/\s/g, ' ');

describe('shareText', () => {
	it('names the home, where it is and its facts in the member’s language', () => {
		overwriteGetLocale(() => 'sv');
		expect(textOf(home)).toBe(
			'Exempelgatan 12, Exempelstad, 2,5 rum, 58 m², 7 600 kr/mån, sök senast 28 dec.'
		);
		overwriteGetLocale(() => 'en');
		expect(textOf(home)).toContain('2.5');
		overwriteGetLocale(() => 'sv');
	});

	const bare = { ...home, rooms: null, size_m2: null, rent_sek: null, closes_at: null };

	it('leaves out what is not known', () => {
		expect(textOf(bare)).toBe('Exempelgatan 12, Exempelstad');
		expect(textOf({ ...bare, area: null })).toBe('Exempelgatan 12');
		expect(textOf({ ...bare, address: null })).toBe('Ljus trea, Exempelstad');
	});

	it('says the area once', () => {
		expect(textOf({ ...bare, address: 'Exempelgatan 12, Exempelstad' })).toBe(
			'Exempelgatan 12, Exempelstad'
		);
	});

	it('leaves out a last day that has passed', () => {
		expect(textOf({ ...bare, closes_at: '2026-12-21' })).toBe('Exempelgatan 12, Exempelstad');
		expect(textOf({ ...bare, closes_at: '2026-12-22' })).toContain('sök senast 22 dec.');
	});
});

describe('shareableAd', () => {
	const ad = (source: string, url: string | null, removed_at: string | null = null) => ({
		source,
		url,
		removed_at
	});

	const adOf = (sources: ReturnType<typeof ad>[], removed_at: string | null = null) =>
		shareableAd({ removed_at, sources });

	it('has no ad for a home without a link', () => {
		expect(adOf([])).toBeNull();
		expect(adOf([ad('manual', null)])).toBeNull();
		expect(adOf([ad('manual', 'javascript:alert(1)')])).toBeNull();
	});

	it('passes over ads that were taken down', () => {
		expect(
			adOf([
				ad('qasa', 'https://example.com/1', '2026-12-20T08:00:00Z'),
				ad('boio', 'https://example.com/2')
			])
		).toEqual({ source: 'boio', url: 'https://example.com/2' });
	});

	it('has no ad for a home that was removed', () => {
		expect(adOf([ad('qasa', 'https://example.com/1')], '2026-12-20T08:00:00Z')).toBeNull();
	});

	it('takes Facebook only when nothing else has the home', () => {
		const facebook = ad('facebook', 'https://example.com/post');
		expect(adOf([facebook, ad('qasa', 'https://example.com/1')])?.source).toBe('qasa');
		expect(adOf([facebook])?.source).toBe('facebook');
	});
});
