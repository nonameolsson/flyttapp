import { describe, expect, it } from 'vitest';
import { movedHouseholdPath } from './legacy-routes.ts';

describe('movedHouseholdPath', () => {
	it('sends each old household page to its new address', () => {
		expect(movedHouseholdPath('')).toBe('/settings/household');
		expect(movedHouseholdPath('areas')).toBe('/search/areas');
		expect(movedHouseholdPath('landlords')).toBe('/search/landlords');
		expect(movedHouseholdPath('costs')).toBe('/finances/costs');
		expect(movedHouseholdPath('messages')).toBe('/finances/templates');
		expect(movedHouseholdPath('towns')).toBe('/search/towns');
	});

	it('keeps the id of an area', () => {
		expect(movedHouseholdPath('areas/new')).toBe('/search/areas/new');
		expect(movedHouseholdPath('areas/3f2a')).toBe('/search/areas/3f2a');
	});

	it('ignores a trailing slash', () => {
		expect(movedHouseholdPath('costs/')).toBe('/finances/costs');
	});

	it('has nothing for an address that never existed', () => {
		expect(movedHouseholdPath('nothing')).toBeNull();
		expect(movedHouseholdPath('costs/extra')).toBeNull();
		expect(movedHouseholdPath('areas/a/b')).toBeNull();
	});
});
