import { describe, expect, it } from 'vitest';
import {
	application,
	interestAd,
	longestWaiting,
	queuesFor,
	throughBoplats
} from '#lib/listings/queue-apply.ts';

const queue = (user_id: string, landlord_id: string | null, joined_on: string, name = null) => ({
	user_id,
	landlord_id,
	name: name as string | null,
	joined_on
});

describe('interestAd', () => {
	const boio = { source: 'boio', url: 'https://boio.example/1' };
	const landlord = { source: 'simrishamns_bostader', url: 'https://landlord.example/1' };

	it("takes the landlord's own page before Boio's", () => {
		expect(interestAd([boio, landlord])).toBe(landlord);
	});

	it("takes Boio's when the landlord's has no address", () => {
		expect(interestAd([{ ...landlord, url: null }, boio])).toBe(boio);
	});

	it('gives nothing without a link', () => {
		expect(interestAd([{ source: 'manual', url: null }])).toBeNull();
	});
});

describe('queuesFor', () => {
	const home = [{ source: 'mkb_fastighets_ab' }];

	it("keeps the queues of the home's landlord", () => {
		const own = queue('a', 'mkb_fastighets_ab', '2024-01-01');
		expect(queuesFor([own, queue('a', 'hkm', '2020-01-01')], home)).toEqual([own]);
	});

	it('counts a typed Boplats Syd for MKB only', () => {
		const boplats = { ...queue('a', null, '2024-01-01'), name: 'Boplats Syd' };
		expect(queuesFor([boplats], home)).toEqual([boplats]);
		expect(queuesFor([boplats], [{ source: 'hkm' }])).toEqual([]);
		expect(throughBoplats(home)).toBe(true);
		expect(throughBoplats([{ source: 'hkm' }])).toBe(false);
	});
});

describe('longestWaiting', () => {
	it('names who joined first, by their oldest queue', () => {
		expect(
			longestWaiting([
				queue('a', 'hkm', '2024-05-01'),
				queue('b', 'hkm', '2023-05-01'),
				queue('a', 'stangastaden', '2022-05-01')
			])
		).toBe('a');
	});

	it('names no one when only one is in the queue, or both joined the same day', () => {
		expect(longestWaiting([queue('a', 'hkm', '2024-05-01')])).toBeNull();
		expect(
			longestWaiting([queue('a', 'hkm', '2024-05-01'), queue('b', 'hkm', '2024-05-01')])
		).toBeNull();
		expect(longestWaiting([])).toBeNull();
	});
});

describe('application', () => {
	it('is the latest applied change', () => {
		const history = [
			{ id: 'c', status: 'viewing_booked' as const },
			{ id: 'b', status: 'applied' as const },
			{ id: 'a', status: 'applied' as const }
		];
		expect(application(history)?.id).toBe('b');
		expect(application([])).toBeNull();
	});
});
