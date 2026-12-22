import { describe, expect, it } from 'vitest';
import { mapPalette, mix, restyle, type MapTokens, type StyleLayer } from './style.ts';

// Lampljus, light.
const tokens: MapTokens = {
	bg: '#efe6d8',
	surface: '#fffaf2',
	text: '#2b211c',
	muted: '#65564a',
	border: '#d8cab6',
	shell: '#3a2a22',
	shellText: '#fbf3e6',
	light: '#f2b84b',
	lightInk: '#7a2e3a',
	carbon: '#7a2e3a',
	accent: '#3a2a22',
	action: '#b04a2b',
	keyline: '#3a2a22'
};

describe('mix', () => {
	it('blends two hex colours', () => {
		expect(mix('#000000', '#ffffff', 0)).toBe('#000000');
		expect(mix('#000000', '#ffffff', 1)).toBe('#ffffff');
		expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
		expect(mix('#f00', '#00f', 0.5)).toBe('#800080');
	});

	it('keeps the first colour when one of them is not a hex value', () => {
		expect(mix('#112233', 'tomato', 0.5)).toBe('#112233');
		expect(mix('', '#ffffff', 0.5)).toBe('');
	});
});

describe('the map palette', () => {
	it('puts the scheme ground on the land and the muted text on labels', () => {
		const palette = mapPalette(tokens);
		expect(palette.land).toBe(tokens.bg);
		expect(palette.label).toBe(tokens.muted);
		expect(palette.halo).toBe(tokens.bg);
	});

	it('follows the scheme: another scheme gives other colours', () => {
		const marin = mapPalette({ ...tokens, bg: '#e3e7ee', accent: '#14295a' });
		expect(marin.water).not.toBe(mapPalette(tokens).water);
	});

	it('keeps water apart from land', () => {
		const palette = mapPalette(tokens);
		expect(palette.water).not.toBe(palette.land);
	});
});

describe('restyle', () => {
	const palette = mapPalette(tokens);
	const layers: StyleLayer[] = [
		{ id: 'background', type: 'background' },
		{ id: 'water', type: 'fill', 'source-layer': 'water' },
		{ id: 'park', type: 'fill', 'source-layer': 'park' },
		{ id: 'building', type: 'fill', 'source-layer': 'building' },
		{ id: 'highway_motorway', type: 'line', 'source-layer': 'transportation' },
		{ id: 'highway_minor', type: 'line', 'source-layer': 'transportation' },
		{ id: 'highway_major_inner', type: 'line', 'source-layer': 'transportation' },
		{ id: 'highway-shield-non-us', type: 'symbol', 'source-layer': 'transportation_name' },
		{ id: 'highway_motorway_casing', type: 'line', 'source-layer': 'transportation' },
		{ id: 'railway', type: 'line', 'source-layer': 'transportation' },
		{ id: 'poi_r20', type: 'symbol', 'source-layer': 'poi' },
		{ id: 'label_town', type: 'symbol', 'source-layer': 'place' }
	];
	const changes = restyle(layers, palette);
	const of = (layer: string) => changes.filter((c) => c.layer === layer);

	it('colours land, water, parks, buildings and roads from the palette', () => {
		expect(of('background')).toEqual([
			{ layer: 'background', kind: 'paint', property: 'background-color', value: palette.land }
		]);
		expect(of('water')[0].value).toBe(palette.water);
		expect(of('park')[0].value).toBe(palette.park);
		expect(of('building')[0].value).toBe(palette.building);
		expect(of('highway_motorway')[0].value).toBe(palette.roadMajor);
		expect(of('highway_minor')[0].value).toBe(palette.roadMinor);
		expect(of('highway_major_inner')[0].value).toBe(palette.roadMajor);
		expect(of('highway_motorway_casing')[0].value).toBe(palette.casing);
		expect(of('railway')[0].value).toBe(palette.rail);
	});

	it('hides road shields, which carry other brands', () => {
		expect(of('highway-shield-non-us')[0]).toMatchObject({ kind: 'layout', value: 'none' });
	});

	it('hides points of interest and recolours the other labels', () => {
		expect(of('poi_r20')).toEqual([
			{ layer: 'poi_r20', kind: 'layout', property: 'visibility', value: 'none' }
		]);
		expect(of('label_town').map((c) => [c.property, c.value])).toEqual([
			['text-color', palette.label],
			['text-halo-color', palette.halo]
		]);
	});
});
