import { describe, expect, it } from 'vitest';
import { findContacts } from './contact.ts';

describe('findContacts', () => {
	it.each([
		['Ring Värden 070-000 00 00', ['070-000 00 00']],
		['Tel: 0414/000 00, kvällar', ['0414/000 00']],
		['Mobil +46 70 000 00 00.', ['+46 70 000 00 00']],
		['Mejla uthyrning@example.com.', ['uthyrning@example.com']],
		['070-000 00 00\n070-000 00 00', ['070-000 00 00']],
		['Ring 070-000 00 00 eller 070-000 00 01', ['070-000 00 00', '070-000 00 01']]
	])('finds the contact in %j', (text, contacts) => {
		expect(findContacts(text)).toEqual(contacts);
	});

	it('leaves rents, dates, times and years alone', () => {
		expect(
			findContacts(
				'Hyra 8 500 kr/mån, 55 kvm. Ledig 2027-02-01 eller 01-02-2027, kl 09-17. Byggt 1968'
			)
		).toEqual([]);
	});
});
