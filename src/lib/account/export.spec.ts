import { describe, expect, it } from 'vitest';
import { exportFileName } from './export.ts';

describe('exportFileName', () => {
	it('names the file after the date', () => {
		expect(exportFileName(new Date('2026-12-19T23:30:00Z'))).toBe('flyttapp-2026-12-19.json');
	});
});
