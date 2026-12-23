import { describe, expect, it } from 'vitest';
import {
	askedKey,
	dropKeptAsks,
	interestAd,
	isAsked,
	placeRow,
	possessive,
	queueAdvice,
	queuesFor,
	queueStandings,
	throughBoplats
} from '#lib/listings/queue-apply.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';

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

const waiting = (user_id: string, joined_on: string, renew_every_months: number | null = null) => ({
	user_id,
	joined_on,
	last_renewed_on: null,
	renew_every_months
});
const advise = (...queues: ReturnType<typeof waiting>[]) =>
	queueAdvice(queueStandings(queues, '2026-12-23'));

describe('queueAdvice', () => {
	it('names who has waited longest', () => {
		expect(advise(waiting('a', '2025-06-01'), waiting('b', '2023-03-01'))).toEqual({
			kind: 'longest',
			member: 'b',
			since: '2023-03-01'
		});
	});

	it('takes each member by their earliest queue', () => {
		expect(
			advise(waiting('a', '2025-06-01'), waiting('b', '2024-01-01'), waiting('a', '2022-02-01'))
		).toEqual({ kind: 'longest', member: 'a', since: '2022-02-01' });
	});

	it('says when only one is in it, or both as long', () => {
		expect(advise(waiting('a', '2024-05-01'))).toEqual({
			kind: 'only',
			member: 'a',
			since: '2024-05-01'
		});
		expect(advise(waiting('a', '2024-05-01'), waiting('b', '2024-05-01'))).toEqual({
			kind: 'tie',
			since: '2024-05-01'
		});
		expect(advise()).toEqual({ kind: 'nobody' });
	});

	it('leaves out a queue whose renewal is overdue', () => {
		expect(advise(waiting('a', '2020-01-01', 12), waiting('b', '2025-06-01'))).toEqual({
			kind: 'only',
			member: 'b',
			since: '2025-06-01'
		});
		expect(advise(waiting('a', '2020-01-01', 12))).toEqual({ kind: 'overdue' });
	});
});

describe('placeRow', () => {
	const row = (status: ListingStatusName, queue_place_of: string | null = null, id = status) => ({
		id,
		status,
		queue_place_of
	});

	it('takes the application, or the line that says whose place', () => {
		expect(placeRow([row('viewing_booked'), row('applied'), row('saved')])?.status).toBe('applied');
		expect(placeRow([row('viewing_booked', 'a'), row('applied')])?.status).toBe('viewing_booked');
	});

	it('takes the newest line of a home that went straight to a viewing', () => {
		expect(placeRow([row('viewing_booked'), row('new')])?.status).toBe('viewing_booked');
	});

	it('forgets what was said before the home was saved again', () => {
		expect(placeRow([row('saved'), row('applied', 'a')])).toBeNull();
		expect(placeRow([row('applied'), row('saved'), row('applied', 'a')])).toEqual(row('applied'));
	});
});

describe('possessive', () => {
	it('writes a name as an owner', () => {
		expect(possessive('Sam', 'sv')).toBe('Sams');
		expect(possessive('Alex', 'sv')).toBe('Alex');
		expect(possessive('Sam', 'en')).toBe('Sam’s');
		expect(possessive('Iris', 'en')).toBe('Iris’');
	});
});

describe('the unanswered question', () => {
	const storage = (entries: Record<string, string>) => {
		const map = new Map(Object.entries(entries));
		return {
			get length() {
				return map.size;
			},
			key: (i: number) => [...map.keys()][i] ?? null,
			getItem: (key: string) => map.get(key) ?? null,
			removeItem: (key: string) => void map.delete(key)
		};
	};

	it('is the member’s own, and goes at sign-out', () => {
		const kept = storage({ [askedKey('a', 'home')]: '1', other: '1' });
		expect(isAsked(kept, askedKey('a', 'home'))).toBe(true);
		expect(isAsked(kept, askedKey('b', 'home'))).toBe(false);
		dropKeptAsks(kept);
		expect(kept.length).toBe(1);
	});
});
