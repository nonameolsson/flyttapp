import { describe, expect, it } from 'vitest';
import {
	draftHasContent,
	draftKey,
	dropDrafts,
	editedSince,
	parseDraft,
	withoutReading,
	type ListingDraft
} from './new-draft.ts';

const NOW = Date.UTC(2026, 11, 22);
const DAY = 24 * 60 * 60 * 1000;

const empty: ListingDraft = {
	at: NOW,
	token: 'a-token',
	fields: { token: 'a-token', address: '', contract_type: 'unknown' },
	typed: [],
	cleared: [],
	box: '',
	reading: null,
	photographed: false,
	position: null
};

function storageWith(entries: Record<string, string>) {
	const map = new Map(Object.entries(entries));
	return {
		get length() {
			return map.size;
		},
		key: (i: number) => [...map.keys()][i] ?? null,
		getItem: (key: string) => map.get(key) ?? null,
		removeItem: (key: string) => void map.delete(key),
		keys: () => [...map.keys()]
	};
}

describe('draftHasContent', () => {
	it('does not count what an untouched form always holds', () => {
		expect(draftHasContent(empty)).toBe(false);
	});

	it('counts a field, the text box and a position', () => {
		expect(draftHasContent({ ...empty, fields: { address: 'Storgatan 1' } })).toBe(true);
		expect(draftHasContent({ ...empty, fields: { contract_type: 'first_hand' } })).toBe(true);
		expect(draftHasContent({ ...empty, box: 'Ledig tvåa' })).toBe(true);
		expect(draftHasContent({ ...empty, position: { lat: 55.5, lng: 14.3, accuracy: 9 } })).toBe(
			true
		);
	});
});

describe('parseDraft', () => {
	it('gives back what was kept, for a week', () => {
		const raw = JSON.stringify({ ...empty, box: 'Ledig tvåa' });
		expect(parseDraft(raw, NOW + 6 * DAY)?.box).toBe('Ledig tvåa');
		expect(parseDraft(raw, NOW + 7 * DAY)).toBeNull();
	});

	it('is null without a draft or when it does not fit', () => {
		expect(parseDraft(null, NOW)).toBeNull();
		expect(parseDraft('{', NOW)).toBeNull();
		expect(parseDraft('{"at":1}', NOW)).toBeNull();
	});
});

describe('dropDrafts', () => {
	it('drops old drafts, or all of them at sign-out, and nothing else', () => {
		const entries = {
			[draftKey('one')]: JSON.stringify(empty),
			[draftKey('two')]: JSON.stringify({ ...empty, at: NOW - 8 * DAY }),
			other: 'kept'
		};
		const old = storageWith(entries);
		dropDrafts(old, 'old', NOW);
		expect(old.keys()).toEqual([draftKey('one'), 'other']);
		const all = storageWith(entries);
		dropDrafts(all, 'all', NOW);
		expect(all.keys()).toEqual(['other']);
	});
});

describe('withoutReading', () => {
	const before: ListingDraft = {
		...empty,
		fields: { address: '', rent_sek: '7000', rooms: '' },
		typed: ['rent_sek', 'rooms'],
		cleared: ['rooms']
	};
	const after = { address: 'Påhittade gatan 3', rent_sek: '7000', rooms: '', size_m2: '55' };

	it('goes back to what was there before the reading', () => {
		const now = { ...before, fields: after };
		expect(editedSince(after, now)).toEqual([]);
		expect(withoutReading(before, after, now)).toEqual(before);
	});

	it('keeps what the member wrote after it', () => {
		const now = {
			...before,
			fields: { ...after, rent_sek: '7100', rooms: '2' },
			typed: ['rent_sek', 'rooms']
		};
		expect(editedSince(after, now)).toEqual(['rent_sek', 'rooms']);
		const undone = withoutReading(before, after, now);
		expect(undone.fields).toEqual({ address: '', rent_sek: '7100', rooms: '2' });
		expect(undone.typed).toEqual(['rent_sek', 'rooms']);
		expect(undone.cleared).toEqual([]);
	});

	it('leaves a field open that the member emptied of what was read', () => {
		const now = {
			...before,
			fields: { ...after, address: '' },
			typed: [...before.typed, 'address'],
			cleared: ['rooms', 'address']
		};
		expect(withoutReading(before, after, now)).toEqual(before);
	});
});
