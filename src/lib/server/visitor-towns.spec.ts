import { describe, expect, it } from 'vitest';
import { foldTown } from '#lib/towns.ts';
import { townPattern } from './visitor-towns';

describe('townPattern', () => {
	it('finds a town with or without its marks', () => {
		expect(foldTown('Malmö')).toBe('malmo');
		expect(townPattern('Malmö')).toBe(townPattern('malmo'));
		expect(townPattern('malmo')).toBe('m_lm_%');
	});

	it("drops LIKE's own signs", () => {
		expect(townPattern('%_\\*')).toBe('%');
	});
});
