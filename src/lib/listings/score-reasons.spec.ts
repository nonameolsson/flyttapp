import { describe, expect, it } from 'vitest';
import type { FactorScore } from '#lib/scoring.ts';
import { scoreReasons } from './score-reasons.ts';

const factor = (
	name: FactorScore['factor'],
	value: number,
	weight: number,
	more: Partial<FactorScore> = {}
): FactorScore => ({ factor: name, value, weight, missing: false, unused: false, ...more });

describe('scoreReasons', () => {
	it('names what matters most to the member first, two each way', () => {
		expect(
			scoreReasons([
				factor('freshness', 1, 1),
				factor('size', 0.9, 5),
				factor('distance', 1, 3),
				factor('price', 0.4, 8),
				factor('move_in', 0, 1)
			])
		).toEqual({ up: ['size', 'distance'], down: ['price', 'move_in'] });
	});

	it('leaves out what is in between, unknown or not used', () => {
		expect(
			scoreReasons([
				factor('price', 0.6, 5),
				factor('outdoor', 0.5, 5, { missing: true }),
				factor('commute', 1, 0, { unused: true })
			])
		).toEqual({ up: [], down: [] });
	});
});
