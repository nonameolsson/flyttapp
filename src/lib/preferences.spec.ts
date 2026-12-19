import { describe, expect, it } from 'vitest';
import { parseSettingsForm } from './preferences';

function settingsForm(overrides: Record<string, string | null> = {}): FormData {
	const fields: Record<string, string | null> = {
		display_name: 'Testperson',
		language: 'sv',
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
		...overrides
	};
	const form = new FormData();
	for (const [key, value] of Object.entries(fields)) {
		if (value !== null) form.set(key, value);
	}
	return form;
}

describe('parseSettingsForm', () => {
	it('reads a valid form', () => {
		const result = parseSettingsForm(settingsForm());
		expect(result).toEqual({
			ok: true,
			value: {
				display_name: 'Testperson',
				language: 'sv',
				preferences: {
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
					quiet_hours_end: '07:00'
				}
			}
		});
	});

	it('treats empty optional fields as unset', () => {
		const result = parseSettingsForm(
			settingsForm({ display_name: '  ', target_move_in: '', include_utilities: null })
		);
		expect(result.ok && result.value.display_name).toBeNull();
		expect(result.ok && result.value.preferences.target_move_in).toBeNull();
		expect(result.ok && result.value.preferences.include_utilities).toBe(false);
	});

	it('accepts a decimal comma for the radius', () => {
		const result = parseSettingsForm(settingsForm({ radius_km: '7,5' }));
		expect(result.ok && result.value.preferences.radius_km).toBe(7.5);
	});

	it('falls back to Swedish for an unknown language', () => {
		const result = parseSettingsForm(settingsForm({ language: 'de' }));
		expect(result.ok && result.value.language).toBe('sv');
	});

	it('rejects ranges where the maximum is below the minimum', () => {
		const result = parseSettingsForm(settingsForm({ rent_max: '7000', rooms_max: '1' }));
		expect(result).toEqual({ ok: false, errors: { rent_max: true, rooms_max: true } });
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
			alert_threshold: true,
			over_budget_pct: true,
			quiet_hours_start: true,
			target_move_in: true,
			rent_min: true
		});
	});
});
