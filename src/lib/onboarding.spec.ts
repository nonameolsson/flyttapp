import { describe, expect, it } from 'vitest';
import {
	canSkip,
	currentStep,
	isFounder,
	firstStep,
	extraHomeFields,
	homeSearchForm,
	isOptional,
	nextStep,
	previousStep,
	townAreaForm,
	wizardSteps,
	hasFound,
	parseNewHome,
	startPage,
	type WizardState
} from './onboarding.ts';
import { parseAreaForm } from './area.ts';
import { parseSearchForm } from './preferences.ts';
import type { Landlord } from './landlords.ts';

const open = { displayName: null, signed: false, underWay: 0, place: null } as const;
const newcomer: WizardState = { ...open, hasHousehold: false, founder: true, areas: 0 };
const founded: WizardState = { ...newcomer, hasHousehold: true, displayName: 'Alex' };
const withTown: WizardState = { ...founded, areas: 1 };
const invited: WizardState = { ...open, hasHousehold: true, founder: false, areas: 2 };
const found: WizardState = { ...founded, place: 'found' };

describe('isFounder', () => {
	it('gives the founder steps to the creator, and to whoever stays after they leave', () => {
		expect(isFounder('a', 'a', ['a', 'b'])).toBe(true);
		expect(isFounder('a', 'b', ['a', 'b'])).toBe(false);
		expect(isFounder('a', 'b', ['b'])).toBe(true);
		expect(isFounder(null, 'b', ['b'])).toBe(true);
	});
});

describe('wizard steps', () => {
	it('gives the founder five steps and an invited member three', () => {
		expect(wizardSteps(newcomer)).toEqual(['household', 'town', 'home', 'invite', 'device']);
		expect(wizardSteps(invited)).toEqual(['name', 'home', 'device']);
	});

	it('asks for the address in place of the town and wishes once a home is found', () => {
		expect(wizardSteps(found)).toEqual(['household', 'new_home', 'invite', 'device']);
		expect(firstStep(found)).toBe('new_home');
		expect(currentStep(found, 'device')).toBe('new_home');
		expect(canSkip('new_home', found)).toBe(false);
		expect(firstStep({ ...found, signed: true })).toBe('invite');
	});

	it('remembers a found home by what is saved once the answer is gone', () => {
		expect(hasFound({ ...founded, signed: true })).toBe(true);
		// A household that searched first and signed later keeps the searching steps.
		expect(hasFound({ ...withTown, signed: true })).toBe(false);
		expect(hasFound({ ...founded, signed: true, place: 'looking' })).toBe(false);
	});

	it('asks an invited member for wishes only while no home is under way', () => {
		expect(wizardSteps({ ...invited, underWay: 1 })).toEqual(['name', 'device']);
		expect(wizardSteps({ ...invited, signed: true })).toEqual(['name', 'device']);
	});

	it('leads to what the household is in the middle of', () => {
		expect(startPage(withTown)).toBe('feed');
		expect(startPage({ ...withTown, underWay: 2 })).toBe('ongoing');
		expect(startPage({ ...withTown, underWay: 2, signed: true })).toBe('move');
	});

	it('starts at the first unanswered step', () => {
		expect(firstStep(newcomer)).toBe('household');
		expect(firstStep(founded)).toBe('town');
		expect(firstStep(withTown)).toBe('home');
		expect(firstStep(invited)).toBe('name');
		expect(firstStep({ ...invited, displayName: 'Kim' })).toBe('home');
	});

	it('never goes past an unanswered required step', () => {
		expect(currentStep(newcomer, 'device')).toBe('household');
		expect(currentStep(founded, 'home')).toBe('town');
		expect(currentStep(founded, 'household')).toBe('household');
		expect(currentStep(withTown, 'device')).toBe('device');
		expect(currentStep(withTown, 'household')).toBe('household');
	});

	it('ignores steps that are not on the member’s path', () => {
		expect(currentStep(invited, 'town')).toBe('name');
		expect(currentStep(withTown, 'name')).toBe('home');
		expect(currentStep(withTown, null)).toBe('home');
	});

	it('moves forward and back', () => {
		const steps = wizardSteps(withTown);
		expect(nextStep(steps, 'home')).toBe('invite');
		expect(nextStep(steps, 'device')).toBeNull();
		expect(previousStep(steps, 'home')).toBe('town');
		expect(previousStep(steps, 'household')).toBeNull();
	});

	it('lets only the wishes, invitation and device be skipped', () => {
		expect(isOptional('household')).toBe(false);
		expect(isOptional('town')).toBe(false);
		expect(isOptional('name')).toBe(false);
		expect(isOptional('home')).toBe(true);
		expect(isOptional('invite')).toBe(true);
		expect(isOptional('device')).toBe(true);
	});

	it('lets a required step be skipped once the data answers it', () => {
		expect(canSkip('household', newcomer)).toBe(false);
		expect(canSkip('household', founded)).toBe(true);
		expect(canSkip('town', founded)).toBe(false);
		expect(canSkip('town', withTown)).toBe(true);
		expect(canSkip('name', invited)).toBe(false);
		expect(canSkip('name', { ...invited, displayName: 'Robin' })).toBe(true);
		expect(canSkip('home', newcomer)).toBe(true);
	});
});

const catalog: Landlord[] = [
	{ id: 'town_homes', name: 'Ortens Bostäder', municipality: 'Exempelby', website: null },
	{ id: 'via_boio', name: 'Boio-värden', municipality: 'Exempelby', website: null, boio_slug: 'x' },
	{ id: 'elsewhere', name: 'Annanstans AB', municipality: 'Annanstad', website: null }
];

describe('townAreaForm', () => {
	it('builds an area that parseAreaForm accepts, with the local landlords on', () => {
		const form = townAreaForm(
			{
				name: 'Exempelby',
				center: { lat: 55.5, lng: 14.3 },
				townId: 42,
				municipality: 'Exempelby'
			},
			catalog
		);
		const parsed = parseAreaForm(
			form,
			catalog.map((l) => l.id)
		);
		expect(parsed).toEqual({
			ok: true,
			value: {
				name: 'Exempelby',
				center_lat: 55.5,
				center_lng: 14.3,
				qasa_area: 'se/exempelby',
				landlords: ['town_homes'],
				town_id: 42
			}
		});
	});

	it('takes typed coordinates for a place that is not listed', () => {
		const form = townAreaForm(
			{ name: 'Lillby', center: '55.1, 13.9', townId: null, municipality: 'Lillby' },
			catalog
		);
		const parsed = parseAreaForm(form, []);
		expect(parsed.ok && parsed.value.town_id).toBeNull();
		expect(parsed.ok && parsed.value.center_lat).toBe(55.1);
	});

	it('reports a missing center', () => {
		const form = townAreaForm(
			{ name: 'Lillby', center: '', townId: null, municipality: 'Lillby' },
			catalog
		);
		expect(parseAreaForm(form, [])).toEqual({ ok: false, errors: { center: true } });
	});
});

describe('homeSearchForm', () => {
	const saved = {
		rent_min: 8000,
		rent_max: 10000,
		over_budget_pct: 10,
		include_utilities: true,
		radius_km: 15,
		rooms_min: 2,
		rooms_max: 4,
		target_move_in: null
	};

	it('keeps the other wishes and saves the three answers', () => {
		const parsed = parseSearchForm(
			homeSearchForm(saved, { rent_max: '9500', rooms_min: '3', target_move_in: '2027-04-01' })
		);
		expect(parsed).toEqual({
			ok: true,
			value: { ...saved, rent_max: 9500, rooms_min: 3, target_move_in: '2027-04-01' }
		});
	});

	it('moves the lowest rent and the most rooms so the pairs stay in order', () => {
		const parsed = parseSearchForm(
			homeSearchForm(saved, { rent_max: '6000', rooms_min: '5', target_move_in: '' })
		);
		expect(parsed.ok && parsed.value).toMatchObject({
			rent_min: 6000,
			rent_max: 6000,
			rooms_min: 5,
			rooms_max: 5,
			target_move_in: null
		});
	});

	it('takes the fields a used description set, keeping the pairs in order', () => {
		const parsed = parseSearchForm(
			homeSearchForm(
				saved,
				{ rent_max: '9000', rooms_min: '2', target_move_in: '' },
				{
					rent_min: '9500',
					over_budget_pct: '0',
					include_utilities: '',
					radius_km: '5',
					rooms_max: '3'
				}
			)
		);
		expect(parsed).toEqual({
			ok: true,
			value: {
				rent_min: 9000,
				rent_max: 9000,
				over_budget_pct: 0,
				include_utilities: false,
				radius_km: 5,
				rooms_min: 2,
				rooms_max: 3,
				target_move_in: null
			}
		});
	});

	it('reports a rent that is not a number', () => {
		const parsed = parseSearchForm(
			homeSearchForm(saved, { rent_max: 'mycket', rooms_min: '2', target_move_in: '' })
		);
		expect(parsed.ok).toBe(false);
	});
});

describe('parseNewHome', () => {
	const form = (address: string, day: string) => {
		const sent = new FormData();
		sent.set('address', address);
		sent.set('move_in_on', day);
		return sent;
	};

	it('takes an address, with or without the day', () => {
		expect(parseNewHome(form(' Provvägen 3 ', '2027-04-01'))).toEqual({
			ok: true,
			value: { address: 'Provvägen 3', available_from: '2027-04-01' }
		});
		expect(parseNewHome(form('Provvägen 3', ''))).toMatchObject({
			ok: true,
			value: { available_from: null }
		});
	});

	it('says what is wrong', () => {
		expect(parseNewHome(form('', 'snart'))).toEqual({
			ok: false,
			errors: { address: 'required', move_in_on: 'date' }
		});
		expect(parseNewHome(form('a'.repeat(301), ''))).toEqual({
			ok: false,
			errors: { address: 'too_long' }
		});
	});
});

describe('extraHomeFields', () => {
	it('reads only the extra fields the form holds', () => {
		const form = new FormData();
		form.set('rent_max', '9000');
		form.set('radius_km', ' 5 ');
		form.set('include_utilities', '');
		expect(extraHomeFields(form)).toEqual({ radius_km: '5', include_utilities: '' });
	});
});
