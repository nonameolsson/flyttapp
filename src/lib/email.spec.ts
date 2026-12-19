import { describe, expect, it } from 'vitest';
import { checkNewEmail, emailChangeError } from './email.ts';

describe('checkNewEmail', () => {
	it('trims and lower-cases a valid address', () => {
		expect(checkNewEmail('  New.Person@Example.com ', 'old@example.com')).toEqual({
			ok: true,
			email: 'new.person@example.com'
		});
	});

	it('rejects a malformed or missing address', () => {
		expect(checkNewEmail('not-an-address', 'old@example.com')).toEqual({
			ok: false,
			problem: 'invalid'
		});
		expect(checkNewEmail(null, 'old@example.com')).toEqual({ ok: false, problem: 'invalid' });
		expect(checkNewEmail(`${'a'.repeat(250)}@example.com`, 'old@example.com')).toEqual({
			ok: false,
			problem: 'invalid'
		});
	});

	it('rejects the address the member already has', () => {
		expect(checkNewEmail('OLD@example.com', 'old@example.com')).toEqual({
			ok: false,
			problem: 'same'
		});
	});
});

describe('emailChangeError', () => {
	it('maps Supabase error codes', () => {
		expect(emailChangeError('email_exists')).toBe('taken');
		expect(emailChangeError('email_address_invalid')).toBe('invalid');
		expect(emailChangeError('over_email_send_rate_limit')).toBe('rate_limit');
		expect(emailChangeError('email_address_not_authorized')).toBe('not_authorized');
		expect(emailChangeError(undefined)).toBe('failed');
	});
});
