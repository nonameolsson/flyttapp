/**
 * Changing the member's own sign-in email (spec 7.1). Supabase Auth sends a
 * confirmation link, and the address changes only once it is opened; with
 * "Secure email change" on (the default), links go to both the current and
 * the new address and both must be opened.
 */

/** The same loose check as sign-in and sign-up; Supabase checks it again. */
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type EmailProblem = 'invalid' | 'same';

export type NewEmail = { ok: true; email: string } | { ok: false; problem: EmailProblem };

/** Reads a new address, trimmed and lower-cased like `profile.email`. */
export function checkNewEmail(value: unknown, current: string): NewEmail {
	const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
	if (!EMAIL_PATTERN.test(email) || email.length > 254) return { ok: false, problem: 'invalid' };
	if (email === current.trim().toLowerCase()) return { ok: false, problem: 'same' };
	return { ok: true, email };
}

/** Why Supabase refused an email change, in words the page can show. */
export type EmailChangeError = 'taken' | 'invalid' | 'rate_limit' | 'not_authorized' | 'failed';

export function emailChangeError(code: string | undefined): EmailChangeError {
	switch (code) {
		case 'email_exists':
		case 'user_already_exists':
			return 'taken';
		case 'email_address_invalid':
		case 'validation_failed':
			return 'invalid';
		case 'over_email_send_rate_limit':
		case 'over_request_rate_limit':
			return 'rate_limit';
		case 'email_address_not_authorized':
			return 'not_authorized';
		default:
			return 'failed';
	}
}

/** Where the confirmation links lead once opened (see /auth/confirm). */
export const EMAIL_CHANGE_DONE = '/settings/account?email=changed';
/** The first of two links was opened; the other address still has one. */
export const EMAIL_CHANGE_HALF = '/settings/account?email=confirm_other';
