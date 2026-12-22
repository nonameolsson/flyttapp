/**
 * Personal passwords (spec 7.1): each member may set their own password as an
 * alternative to the email link. Never shared between members.
 */
export const PASSWORD_MIN_LENGTH = 8;
/** Supabase Auth hashes with bcrypt, which reads at most 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

/** Where "Forgot password?" leads once signed in: the form for a new one. */
export const NEW_PASSWORD_PATH = '/settings/account?password=new';

export type PasswordProblem = 'too_short' | 'too_long' | 'mismatch';

/** Checks a new password and its confirmation; null when it is fine. */
export function checkNewPassword(password: string, confirmation: string): PasswordProblem | null {
	if (password.length < PASSWORD_MIN_LENGTH) return 'too_short';
	if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'too_long';
	if (password !== confirmation) return 'mismatch';
	return null;
}
