import { describe, expect, it } from 'vitest';
import { floorPlansOf } from './floor-plans.ts';

describe('floorPlansOf', () => {
	it('gathers the plans of every source once and tells a PDF from a picture', () => {
		expect(
			floorPlansOf([
				{ floor_plans: ['https://example.com/a.png', 'https://example.com/b.PDF'] },
				{ floor_plans: ['https://example.com/a.png'] },
				{ floor_plans: null }
			])
		).toEqual([
			{ url: 'https://example.com/a.png', kind: 'image' },
			{ url: 'https://example.com/b.PDF', kind: 'pdf' }
		]);
	});

	it('leaves out what is not a web address', () => {
		expect(
			floorPlansOf([{ floor_plans: ['javascript:alert(1)', 3, 'http://x.se/a.png'] }])
		).toEqual([]);
		expect(floorPlansOf([{ floor_plans: 'https://example.com/a.png' }])).toEqual([]);
	});
});
