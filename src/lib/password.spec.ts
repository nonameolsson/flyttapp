import { describe, expect, it } from 'vitest';
import { checkNewPassword } from './password.ts';

describe('checkNewPassword', () => {
	it('accepts a long enough password that matches its confirmation', () => {
		expect(checkNewPassword('correct horse', 'correct horse')).toBeNull();
	});

	it('rejects short, too long and mismatched passwords', () => {
		expect(checkNewPassword('short', 'short')).toBe('too_short');
		expect(checkNewPassword('å'.repeat(40), 'å'.repeat(40))).toBe('too_long');
		expect(checkNewPassword('correct horse', 'correct hose')).toBe('mismatch');
	});
});
