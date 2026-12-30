import { describe, expect, it } from 'vitest';
import { floorPlansOf } from './floor-plans.ts';

describe('floorPlansOf', () => {
	it('gathers the plans of every source once and has the app draw a PDF', () => {
		expect(
			floorPlansOf('l1', [
				{ floor_plans: ['https://example.com/a.png', 'https://example.com/b.PDF'] },
				{ floor_plans: ['https://example.com/a.png'] },
				{ floor_plans: null }
			])
		).toEqual([
			{ url: 'https://example.com/a.png', kind: 'image', picture: 'https://example.com/a.png' },
			{
				url: 'https://example.com/b.PDF',
				kind: 'pdf',
				picture: '/listings/l1/plan-picture?plan=https%3A%2F%2Fexample.com%2Fb.PDF'
			}
		]);
	});

	it('leaves out what is not a web address', () => {
		expect(
			floorPlansOf('l1', [{ floor_plans: ['javascript:alert(1)', 3, 'http://x.se/a.png'] }])
		).toEqual([]);
		expect(floorPlansOf('l1', [{ floor_plans: 'https://example.com/a.png' }])).toEqual([]);
	});
});
