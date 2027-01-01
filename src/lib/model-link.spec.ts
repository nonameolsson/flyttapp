import { describe, expect, it } from 'vitest';
import type { SharedModelHome } from '#lib/supabase/database.types.ts';
import { parseModelLinkForm, sharedHome } from './model-link.ts';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

const valid = {
	name: ' Vårt nya hem ',
	greeting: ' Hej!\r\nTitta in. ',
	days: '14',
	language: 'sv',
	plan: 'https://img.example/plan.png',
	ratio: '1.25'
};

describe('parseModelLinkForm', () => {
	it('reads a link, without the ad unless it was ticked', () => {
		expect(parseModelLinkForm(form(valid))).toEqual({
			ok: true,
			plan: 'https://img.example/plan.png',
			days: 14,
			ratio: 1.25,
			values: {
				name: 'Vårt nya hem',
				greeting: 'Hej!\nTitta in.',
				days: '14',
				language: 'sv',
				ad: false
			}
		});
		expect(parseModelLinkForm(form({ ...valid, ad: 'on', language: 'en' })).values).toMatchObject({
			ad: true,
			language: 'en'
		});
	});

	it.each([
		['name', { name: '  ' }],
		['name', { name: 'a'.repeat(101) }],
		['greeting', { greeting: 'a'.repeat(1001) }],
		['days', { days: '0' }],
		['days', { days: '91' }],
		['days', { days: '1.5' }],
		['drawing', { ratio: '' }],
		['drawing', { ratio: 'NaN' }],
		['drawing', { ratio: '100' }],
		['drawing', { plan: '' }]
	])('names a bad %s', (problem, change) => {
		expect(parseModelLinkForm(form({ ...valid, ...change }))).toMatchObject({
			ok: false,
			problem
		});
	});
});

/** A drawing 10 metres wide and 8 metres high, with two rooms. */
const model: SharedModelHome = {
	scale: { ax: 0.25, ay: 0.5, bx: 0.75, by: 0.5, length_cm: 500 },
	measures: [],
	rooms: [
		{ name: 'Kök', x1: 0.1, y1: 0.1, x2: 0.45, y2: 0.6 },
		{ name: 'Sovrum', x1: 0.5, y1: 0.1, x2: 0.9, y2: 0.6 }
	],
	doors: [{ x: 0.475, y: 0.3 }],
	wardrobes: [],
	windows: [],
	mirrored: false,
	furniture: [
		{ name: 'Stol', width_cm: 45, depth_cm: 45, x: 0.2, y: 0.2, turn: 90 },
		{ name: 'Stol', width_cm: 45, depth_cm: 45, x: 0.3, y: 0.2, turn: 0 }
	],
	materials: {
		rooms: [{ x: 0.2, y: 0.3, floor: { kind: 'tiles', colour: '#111111' }, wall: null }],
		kitchen: null
	},
	materials_read: {
		rooms: [
			{ x: 0.2, y: 0.3, floor: { kind: 'wood', colour: '#222222' }, wall: null },
			{ x: 0.7, y: 0.3, floor: { kind: 'wood', colour: '#333333' }, wall: null }
		],
		kitchen: { fronts: '#ffffff', top: '#000000', units: [] }
	}
};

describe('sharedHome', () => {
	it('gives the 3D view what it needs, with sizes in the link’s language', () => {
		const shown = sharedHome(model, 1.25, 'sv');
		expect(shown?.drawingCm).toBe(1000);
		expect(shown?.sizes).toEqual([
			{ width: '3,5', depth: '4,0' },
			{ width: '4,0', depth: '4,0' }
		]);
		expect(shown?.home?.floors).toHaveLength(2);
		expect(sharedHome(model, 1.25, 'en')?.sizes[0].width).toBe('3.5');
	});

	it('tells two alike pieces apart', () => {
		expect(sharedHome(model, 1.25, 'sv')?.pieces).toEqual([
			{
				piece: { id: '0', name: 'Stol', width_cm: 45, depth_cm: 45 },
				place: { x: 0.2, y: 0.2, turn: 90 }
			},
			{
				piece: { id: '1', name: 'Stol', width_cm: 45, depth_cm: 45 },
				place: { x: 0.3, y: 0.2, turn: 0 }
			}
		]);
	});

	it('uses the household’s own height of a piece and width of a door', () => {
		const own = sharedHome(
			{
				...model,
				doors: [{ ...model.doors[0], width_cm: 90 }],
				furniture: [{ ...model.furniture[0], height_cm: 110 }]
			},
			1.25,
			'sv'
		);
		expect(own?.pieces[0].piece.height_cm).toBe(110);
		expect(own?.home).not.toEqual(sharedHome(model, 1.25, 'sv')?.home);
	});

	it('lets the household’s corrections count before what AI read', () => {
		const shown = sharedHome(model, 1.25, 'sv');
		expect(shown?.looks.map(({ floor }) => floor?.colour)).toEqual(['#111111', '#333333']);
		expect(shown?.kitchen?.fronts).toBe('#ffffff');
	});

	it('follows what is measured in the home, also without a scale', () => {
		const measure = { width_cm: null, length_cm: null, height_cm: null };
		const measures = [
			{
				...measure,
				room: 'Kök',
				x: 0.275,
				y: 0.35,
				width_cm: 385,
				width_ok: false,
				length_ok: false
			},
			{ ...measure, room: '', x: null, y: null, height_cm: 270, width_ok: false, length_ok: false }
		];
		const shown = sharedHome({ ...model, scale: null, measures }, 1.25, 'sv');
		expect(shown?.drawingCm).toBeCloseTo(1100);
		expect(shown?.sizes[1].width).toBe('4,4');
		expect(shown?.ceiling).toBe(270);
		expect(sharedHome({ ...model, scale: null }, 1.25, 'sv')).toBeNull();
	});

	it('is null when there is nothing to show', () => {
		expect(sharedHome(null, 1.25, 'sv')).toBeNull();
		expect(sharedHome({ ...model, rooms: [] }, 1.25, 'sv')).toBeNull();
	});

	it('turns all of a mirrored plan left to right', () => {
		const windows = [{ x1: 0.2, y1: 0.1, x2: 0.3, y2: 0.1 }];
		const one = sharedHome({ ...model, windows }, 1.25, 'sv')!;
		const other = sharedHome({ ...model, windows, mirrored: true }, 1.25, 'sv')!;
		expect(other.sizes).toEqual(one.sizes);
		expect(other.looks).toEqual(one.looks);
		expect(other.home?.floors[0].x1).toBeCloseTo(10 - one.home!.floors[0].x2, 3);
		expect(other.home?.panes[0].x1).toBeCloseTo(10 - one.home!.panes[0].x2, 3);
		expect(other.home?.passages).toHaveLength(1);
		expect(other.pieces.map(({ place }) => place)).toEqual([
			{ x: 0.8, y: 0.2, turn: 270 },
			{ x: 0.7, y: 0.2, turn: 0 }
		]);
	});
});
