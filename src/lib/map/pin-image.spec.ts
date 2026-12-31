import { describe, expect, it } from 'vitest';
import { parsePinImageName, pinImageName, type PinImageSpec } from './pin-image.ts';

describe('pin image names', () => {
	const specs: PinImageSpec[] = [
		{ kind: 'pin', band: 'strong', score: 87, isNew: true, mark: 'none', ring: null },
		{ kind: 'pin', band: 'set_aside', score: 5, isNew: false, mark: 'acted', ring: 'selected' },
		{ kind: 'pin', band: 'normal', score: 100, isNew: false, mark: 'signed', ring: 'hover' },
		{ kind: 'cluster', count: 12, best: 93 },
		{ kind: 'area-key' },
		{ kind: 'place', category: 'work' },
		{ kind: 'places', count: 3 },
		{ kind: 'place-plate' }
	];

	it('names what to draw, and reads the name back', () => {
		for (const spec of specs) {
			expect(parsePinImageName(pinImageName(spec))).toEqual(spec);
		}
		expect(pinImageName(specs[0])).toBe('pin:strong:87:1:none');
		expect(pinImageName(specs[1])).toBe('pin:set_aside:5:0:acted:selected');
	});

	it('does not draw names that are not its own', () => {
		for (const name of [
			'',
			'airport',
			'pin:gold:1:0:none',
			'pin:normal:x:0:none',
			'cluster:a:b',
			'place:bus',
			'places:1'
		]) {
			expect(parsePinImageName(name)).toBeNull();
		}
		expect(parsePinImageName('pin:normal:50:0:none:glow')).toBeNull();
	});
});
