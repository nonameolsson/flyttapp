import { describe, expect, it } from 'vitest';
import { databaseErrorCode } from './errors';

describe('databaseErrorCode', () => {
	it('recognises codes raised by the database functions', () => {
		expect(databaseErrorCode('household_full')).toBe('household_full');
		expect(databaseErrorCode('already_invited')).toBe('already_invited');
	});

	it('returns null for anything else', () => {
		expect(databaseErrorCode('duplicate key value violates unique constraint')).toBeNull();
		expect(databaseErrorCode(undefined)).toBeNull();
		expect(databaseErrorCode('toString')).toBeNull();
	});
});
