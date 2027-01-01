import { describe, expect, it } from 'vitest';
import { leftHouseholdNote, memberLeftNotice, waitingInvite, MEMBERS_URL } from './household.ts';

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

describe('waitingInvite', () => {
	const email = 'alex@example.com';
	const invited = (created_at: string, to = email) => ({ email: to, created_at });

	it('knows that an email went out after the invitation', () => {
		expect(
			waitingInvite('2026-12-19T10:00:01Z', email, [invited('2026-12-19T10:00:00.5+00:00')])
		).toEqual({ since: '2026-12-19T10:00:01Z', emailed: true });
	});

	it('knows that none has since they were added, whatever came before', () => {
		const added = '2026-12-20T08:00:00Z';
		expect(
			waitingInvite('2026-12-19T10:00:00Z', email, [
				invited('2026-12-19T09:00:00Z'),
				invited(added),
				invited('2026-12-21T00:00:00Z', 'sam@example.com')
			])
		).toEqual({ since: added, emailed: false });
	});

	it('trusts the email when there is no invitation to compare with', () => {
		expect(waitingInvite('2026-12-19T10:00:00Z', email, [])).toMatchObject({ emailed: true });
	});
});
