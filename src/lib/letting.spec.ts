import { describe, expect, it } from 'vitest';
import { lettingOf, queueLandlordOf } from './letting.ts';

describe('how a home is let', () => {
	it('goes by queue when any source is a queue landlord', () => {
		expect(lettingOf('first_hand', ['simrishamns_bostader'])).toBe('queue');
		expect(lettingOf('first_hand', ['boio', 'simrishamns_bostader'])).toBe('queue');
		expect(lettingOf('unknown', ['mkb_fastighets_ab'])).toBe('queue');
		expect(queueLandlordOf(['boio', 'stangastaden'])?.id).toBe('stangastaden');
	});
	it('is second-hand by the contract', () => {
		expect(lettingOf('second_hand', ['qasa'])).toBe('second_hand');
	});
	it('is not known otherwise', () => {
		expect(lettingOf('first_hand', ['boio'])).toBe('unknown');
		expect(lettingOf('first_hand', ['hkm'])).toBe('unknown');
		expect(lettingOf('unknown', [])).toBe('unknown');
	});
});
