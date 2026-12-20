import { describe, expect, it } from 'vitest';
import { leftHouseholdNote, memberLeftNotice, MEMBERS_URL } from './household.ts';

describe('leftHouseholdNote', () => {
	it('says nothing when the person never left a household', () => {
		expect(leftHouseholdNote(null, null)).toBeNull();
		expect(leftHouseholdNote(null, 'Vårt hem')).toBeNull();
	});

	it('names the household for each reason', () => {
		expect(leftHouseholdNote('removed', 'Vårt hem')).toContain('Vårt hem');
		expect(leftHouseholdNote('left', 'Vårt hem')).toContain('Vårt hem');
		expect(leftHouseholdNote('deleted', 'Vårt hem')).toContain('Vårt hem');
	});

	it('tells each reason apart', () => {
		const notes = new Set(
			(['removed', 'left', 'deleted'] as const).map((reason) =>
				leftHouseholdNote(reason, 'Vårt hem')
			)
		);
		expect(notes.size).toBe(3);
	});
});

describe('memberLeftNotice', () => {
	it('uses the display name in the stayer’s language', () => {
		const sv = memberLeftNotice('Sam', 'sv');
		const en = memberLeftNotice('Sam', 'en');
		expect(sv.title).toBe('Sam har lämnat hushållet');
		expect(en.title).toBe('Sam left the household');
		expect(sv.url).toBe(MEMBERS_URL);
	});

	it('falls back to “the other member” without a name', () => {
		expect(memberLeftNotice(null, 'en').title).toBe('The other member left the household');
		expect(memberLeftNotice('  ', 'sv').title).toBe('Den andra medlemmen har lämnat hushållet');
	});
});
