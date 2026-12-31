import { describe, expect, it } from 'vitest';
import { pageRows } from './page-rows.ts';

const calm = { viewingPassed: false, warned: false };

describe('pageRows', () => {
	it('starts with the home while it is judged', () => {
		expect(pageRows('new', calm)[0]).toBe('home');
		expect(pageRows('saved', calm).at(-1)).toBe('application');
	});

	it('puts first what the stage is about', () => {
		expect(pageRows('applied', calm)[0]).toBe('application');
		expect(pageRows('viewing_booked', calm).slice(0, 2)).toEqual(['visit', 'home']);
		expect(pageRows('viewing_booked', { ...calm, viewingPassed: true }).slice(0, 2)).toEqual([
			'visit',
			'application'
		]);
		expect(pageRows('offered', calm)[0]).toBe('trust');
	});

	it('leads with the contract while the home is warned, whatever the stage', () => {
		expect(pageRows('new', { ...calm, warned: true })[0]).toBe('trust');
		expect(pageRows('applied', { ...calm, warned: true })[0]).toBe('trust');
	});

	it('has the six rows, each once, at every stage', () => {
		for (const status of ['new', 'applied', 'viewing_booked', 'offered', 'signed'] as const)
			expect(new Set(pageRows(status, { ...calm, warned: true })).size).toBe(6);
	});
});
