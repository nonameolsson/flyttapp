import { describe, expect, it } from 'vitest';
import { parseProfileForm, parseSettingsForm, parseWeightsForm } from './preferences';

function settingsForm(overrides: Record<string, string | null> = {}): FormData {
	const fields: Record<string, string | null> = {
		rent_min: '8000',
		rent_max: '10000',
		over_budget_pct: '10',
		include_utilities: 'on',
		radius_km: '15',
		rooms_min: '2',
		rooms_max: '4',
		target_move_in: '2027-04-01',
		alert_threshold: '70',
		quiet_hours_start: '22:00',
		quiet_hours_end: '07:00',
		reminder_saved_days: '3',
		...overrides
	};
	const form = new FormData();
	for (const [key, value] of Object.entries(fields)) {
		if (value !== null) form.set(key, value);
	}
	if (!('reminder_hours_before' in overrides)) {
		form.append('reminder_hours_before', '24');
		form.append('reminder_hours_before', '2');
	}
	return form;
}

describe('parseSettingsForm', () => {
	it('reads a valid form', () => {
		const result = parseSettingsForm(settingsForm());
		expect(result).toEqual({
			ok: true,
			value: {
				rent_min: 8000,
				rent_max: 10000,
				over_budget_pct: 10,
				include_utilities: true,
				radius_km: 15,
				rooms_min: 2,
				rooms_max: 4,
				target_move_in: '2027-04-01',
				alert_threshold: 70,
				quiet_hours_start: '22:00',
				quiet_hours_end: '07:00',
				reminder_hours_before: [24, 2],
				reminder_saved_days: 3
			}
		});
	});

	it('reads reminder settings, with none ticked as off', () => {
		const off = parseSettingsForm(
			settingsForm({ reminder_hours_before: null, reminder_saved_days: '0' })
		);
		expect(off.ok && off.value.reminder_hours_before).toEqual([]);
		expect(off.ok && off.value.reminder_saved_days).toBe(0);

		const odd = parseSettingsForm(
			settingsForm({ reminder_hours_before: '5', reminder_saved_days: '4' })
		);
		expect(odd).toEqual({
			ok: false,
			errors: { reminder_hours_before: 'invalid', reminder_saved_days: 'invalid' }
		});
	});

	it('treats empty optional fields as unset', () => {
		const result = parseSettingsForm(settingsForm({ target_move_in: '', include_utilities: null }));
		expect(result.ok && result.value.target_move_in).toBeNull();
		expect(result.ok && result.value.include_utilities).toBe(false);
	});

	it('accepts a decimal comma for the radius', () => {
		const result = parseSettingsForm(settingsForm({ radius_km: '7,5' }));
		expect(result.ok && result.value.radius_km).toBe(7.5);
	});

	it('accepts spaces as thousands separators', () => {
		const result = parseSettingsForm(settingsForm({ rent_min: '8 000', rent_max: '10\u00a0000' }));
		expect(result.ok && [result.value.rent_min, result.value.rent_max]).toEqual([8000, 10000]);
	});

	it('says when a range maximum is below its minimum', () => {
		const result = parseSettingsForm(settingsForm({ rent_max: '7000', rooms_max: '1' }));
		expect(result).toEqual({
			ok: false,
			errors: { rent_max: 'below_min', rooms_max: 'below_min' }
		});
	});

	it('rejects values outside the allowed limits', () => {
		const result = parseSettingsForm(
			settingsForm({
				alert_threshold: '101',
				over_budget_pct: '-1',
				quiet_hours_start: '25:00',
				target_move_in: 'soon',
				rent_min: 'abc'
			})
		);
		expect(result.ok).toBe(false);
		expect(!result.ok && result.errors).toEqual({
			alert_threshold: 'invalid',
			over_budget_pct: 'invalid',
			quiet_hours_start: 'invalid',
			target_move_in: 'invalid',
			rent_min: 'invalid'
		});
	});
});

describe('parseProfileForm', () => {
	function profileForm(fields: Record<string, string>): FormData {
		const form = new FormData();
		for (const [key, value] of Object.entries(fields)) form.set(key, value);
		return form;
	}

	it('reads the name and language', () => {
		expect(parseProfileForm(profileForm({ display_name: ' Testperson ', language: 'en' }))).toEqual(
			{
				ok: true,
				value: { display_name: 'Testperson', language: 'en' }
			}
		);
	});

	it('treats an empty name as unset', () => {
		const result = parseProfileForm(profileForm({ display_name: '  ', language: 'sv' }));
		expect(result.ok && result.value.display_name).toBeNull();
	});

	it('falls back to Swedish for an unknown language', () => {
		const result = parseProfileForm(profileForm({ display_name: '', language: 'de' }));
		expect(result.ok && result.value.language).toBe('sv');
	});

	it('rejects a name over 100 characters', () => {
		expect(
			parseProfileForm(profileForm({ display_name: 'x'.repeat(101), language: 'sv' }))
		).toEqual({
			ok: false
		});
	});
});

describe('parseWeightsForm', () => {
	function weightsForm(overrides: Record<string, string> = {}): FormData {
		const form = new FormData();
		const fields = {
			weight_price: '9',
			weight_size: '5',
			weight_freshness: '0',
			weight_condition: '10',
			weight_outdoor: '3',
			weight_distance: '7',
			weight_move_in: '5',
			...overrides
		};
		for (const [key, value] of Object.entries(fields)) form.set(key, value);
		return form;
	}

	it('reads all seven weights', () => {
		expect(parseWeightsForm(weightsForm())).toEqual({
			weight_price: 9,
			weight_size: 5,
			weight_freshness: 0,
			weight_condition: 10,
			weight_outdoor: 3,
			weight_distance: 7,
			weight_move_in: 5
		});
	});

	it('rejects weights outside 0 to 10 or missing ones', () => {
		expect(parseWeightsForm(weightsForm({ weight_price: '11' }))).toBeNull();
		expect(parseWeightsForm(weightsForm({ weight_size: '-1' }))).toBeNull();
		expect(parseWeightsForm(weightsForm({ weight_outdoor: '' }))).toBeNull();
	});
});
