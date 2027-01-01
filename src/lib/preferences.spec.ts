import { describe, expect, it } from 'vitest';
import { parseAlertForm, parseProfileForm, parseSearchForm, parseWeightsForm } from './preferences';

function formOf(fields: Record<string, string | null>): FormData {
	const form = new FormData();
	for (const [key, value] of Object.entries(fields)) {
		if (value !== null) form.set(key, value);
	}
	return form;
}

function searchForm(overrides: Record<string, string | null> = {}): FormData {
	return formOf({
		rent_min: '8000',
		rent_max: '10000',
		over_budget_pct: '10',
		include_utilities: 'on',
		radius_km: '15',
		rooms_min: '2',
		rooms_max: '4',
		target_move_in: '2027-04-01',
		...overrides
	});
}

function alertForm(overrides: Record<string, string | null> = {}): FormData {
	const form = formOf({
		alert_threshold: '70',
		quiet_hours_start: '22:00',
		quiet_hours_end: '07:00',
		reminder_saved_days: '3',
		reminder_follow_up_days: '7',
		digest_mode: 'off',
		digest_time: '08:00',
		notify_status_changes: 'all',
		notify_notes: 'on',
		...overrides
	});
	if (!('reminder_hours_before' in overrides)) {
		form.append('reminder_hours_before', '24');
		form.append('reminder_hours_before', '2');
	}
	return form;
}

describe('parseSearchForm', () => {
	it('reads a valid form and only its own columns', () => {
		expect(parseSearchForm(searchForm())).toEqual({
			ok: true,
			value: {
				rent_min: 8000,
				rent_max: 10000,
				over_budget_pct: 10,
				include_utilities: true,
				radius_km: 15,
				rooms_min: 2,
				rooms_max: 4,
				target_move_in: '2027-04-01'
			}
		});
	});

	it('reads the answer about second-hand homes', () => {
		const form = searchForm({ second_hand: 'min_months', second_hand_min_months: '6' });
		const result = parseSearchForm(form);
		expect(result.ok && result.value).toMatchObject({
			second_hand: 'min_months',
			second_hand_min_months: 6
		});
	});

	it('asks for a number of months only when the answer needs one', () => {
		expect(
			parseSearchForm(searchForm({ second_hand: 'min_months', second_hand_min_months: '25' }))
		).toMatchObject({ ok: false, errors: { second_hand_min_months: 'invalid' } });
		const held = parseSearchForm(
			searchForm({ second_hand: 'min_months', second_hand_min_months: '25' })
		);
		expect(!held.ok && 'second_hand' in held.value).toBe(false);
		const result = parseSearchForm(searchForm({ second_hand: 'no', second_hand_min_months: '' }));
		expect(result.ok && result.value.second_hand).toBe('no');
		expect(result.ok && 'second_hand_min_months' in result.value).toBe(false);
	});

	it('rejects an answer that is not one of the three', () => {
		expect(parseSearchForm(searchForm({ second_hand: 'maybe' }))).toMatchObject({
			ok: false,
			errors: { second_hand: 'invalid' }
		});
	});

	it('treats empty optional fields as unset', () => {
		const result = parseSearchForm(searchForm({ target_move_in: '', include_utilities: null }));
		expect(result.ok && result.value.target_move_in).toBeNull();
		expect(result.ok && result.value.include_utilities).toBe(false);
	});

	it('ignores alert fields', () => {
		const form = searchForm();
		form.set('alert_threshold', '999');
		expect(parseSearchForm(form).ok).toBe(true);
	});

	it('accepts a decimal comma for the radius', () => {
		const result = parseSearchForm(searchForm({ radius_km: '7,5' }));
		expect(result.ok && result.value.radius_km).toBe(7.5);
	});

	it('accepts spaces as thousands separators', () => {
		const result = parseSearchForm(searchForm({ rent_min: '8 000', rent_max: '10\u00a0000' }));
		expect(result.ok && [result.value.rent_min, result.value.rent_max]).toEqual([8000, 10000]);
	});

	it('says when a range maximum is below its minimum', () => {
		const result = parseSearchForm(searchForm({ rent_max: '7000', rooms_max: '1' }));
		expect(result).toMatchObject({
			ok: false,
			errors: { rent_max: 'below_min', rooms_max: 'below_min' }
		});
	});

	it('keeps the fields that are right when another is wrong', () => {
		const result = parseSearchForm(searchForm({ rooms_min: '', radius_km: '25' }));
		expect(result).toEqual({
			ok: false,
			errors: { rooms_min: 'invalid' },
			// The other end of the range waits too: alone it could pass the saved one.
			value: {
				rent_min: 8000,
				rent_max: 10000,
				over_budget_pct: 10,
				include_utilities: true,
				radius_km: 25,
				target_move_in: '2027-04-01'
			}
		});
	});

	it('reads units and thousands dots', () => {
		const result = parseSearchForm(
			searchForm({
				rent_min: '8.000',
				rent_max: '11000 kr',
				over_budget_pct: '10 %',
				radius_km: '10 km',
				rooms_min: '2 rum'
			})
		);
		expect(result).toMatchObject({
			ok: true,
			value: { rent_min: 8000, rent_max: 11000, over_budget_pct: 10, radius_km: 10, rooms_min: 2 }
		});
	});

	it('says what is wrong with a rent', () => {
		const problem = (rent_max: string) => {
			const result = parseSearchForm(searchForm({ rent_max }));
			return result.ok ? null : result.errors.rent_max;
		};
		expect(problem(' ')).toBe('empty');
		expect(problem('2 000 000')).toBe('too_high');
		expect(problem('nio tusen')).toBe('invalid');
	});

	it('knows half a room from other wrong numbers', () => {
		const result = parseSearchForm(searchForm({ rooms_min: '2,5', rooms_max: '40' }));
		expect(result).toMatchObject({ errors: { rooms_min: 'half', rooms_max: 'invalid' } });
	});

	it('rejects values outside the allowed limits', () => {
		const result = parseSearchForm(
			searchForm({ over_budget_pct: '-1', target_move_in: 'soon', rent_min: 'abc' })
		);
		expect(result).toMatchObject({
			ok: false,
			errors: { over_budget_pct: 'invalid', target_move_in: 'invalid', rent_min: 'invalid' }
		});
	});
});

describe('parseAlertForm', () => {
	it('reads a valid form and only its own columns', () => {
		expect(parseAlertForm(alertForm())).toEqual({
			ok: true,
			value: {
				alert_threshold: 70,
				quiet_hours_start: '22:00',
				quiet_hours_end: '07:00',
				reminder_hours_before: [24, 2],
				reminder_saved_days: 3,
				reminder_follow_up_days: 7,
				digest_mode: 'off',
				digest_time: '08:00',
				notify_status_changes: 'all',
				notify_notes: true
			}
		});
	});

	it('reads the daily digest and refuses an unknown mode or time', () => {
		const result = parseAlertForm(alertForm({ digest_mode: 'only', digest_time: '07:30' }));
		expect(result.ok && result.value.digest_mode).toBe('only');
		expect(result.ok && result.value.digest_time).toBe('07:30');
		expect(
			parseAlertForm(alertForm({ digest_mode: 'weekly', digest_time: '25:00' }))
		).toMatchObject({
			ok: false,
			errors: { digest_mode: 'invalid', digest_time: 'invalid' }
		});
	});

	it('turns quiet hours off with the box unticked, whatever the times hold', () => {
		const form = alertForm({ quiet_hours: 'off', quiet_hours_start: '' });
		const off = parseAlertForm(form);
		expect(off.ok && [off.value.quiet_hours_start, off.value.quiet_hours_end]).toEqual([
			'00:00',
			'00:00'
		]);

		// Ticked, the box is sent after the hidden "off".
		form.append('quiet_hours', 'on');
		expect(parseAlertForm(form)).toMatchObject({ errors: { quiet_hours_start: 'invalid' } });
	});

	it('reads whether to be told of the other member’s notes', () => {
		const off = alertForm({ notify_notes: 'off' });
		expect(parseAlertForm(off)).toMatchObject({ ok: true, value: { notify_notes: false } });
		off.append('notify_notes', 'on');
		expect(parseAlertForm(off)).toMatchObject({ ok: true, value: { notify_notes: true } });
		off.delete('notify_notes');
		expect(parseAlertForm(off)).toMatchObject({ errors: { notify_notes: 'invalid' } });
	});

	it('reads what to be told of the other member’s changes and refuses an unknown choice', () => {
		const result = parseAlertForm(alertForm({ notify_status_changes: 'important' }));
		expect(result.ok && result.value.notify_status_changes).toBe('important');
		expect(parseAlertForm(alertForm({ notify_status_changes: 'on' }))).toMatchObject({
			ok: false,
			errors: { notify_status_changes: 'invalid' }
		});
	});

	it('leaves include_utilities alone, which an alert save must not reset', () => {
		const result = parseAlertForm(alertForm());
		expect(result.ok && 'include_utilities' in result.value).toBe(false);
	});

	it('reads the days before an application is followed up, 0 as never', () => {
		const off = parseAlertForm(alertForm({ reminder_follow_up_days: '0' }));
		expect(off.ok && off.value.reminder_follow_up_days).toBe(0);
		for (const odd of ['', '4', '-7'])
			expect(parseAlertForm(alertForm({ reminder_follow_up_days: odd }))).toMatchObject({
				ok: false,
				errors: { reminder_follow_up_days: 'invalid' }
			});
	});

	it('reads reminder settings, with none ticked as off', () => {
		const off = parseAlertForm(
			alertForm({ reminder_hours_before: null, reminder_saved_days: '0' })
		);
		expect(off.ok && off.value.reminder_hours_before).toEqual([]);
		expect(off.ok && off.value.reminder_saved_days).toBe(0);

		const odd = parseAlertForm(alertForm({ reminder_hours_before: '5', reminder_saved_days: '4' }));
		expect(odd).toMatchObject({
			ok: false,
			errors: { reminder_hours_before: 'invalid', reminder_saved_days: 'invalid' }
		});
	});

	it('says what is wrong with a rent', () => {
		const problem = (rent_max: string) => {
			const result = parseSearchForm(searchForm({ rent_max }));
			return result.ok ? null : result.errors.rent_max;
		};
		expect(problem(' ')).toBe('empty');
		expect(problem('2 000 000')).toBe('too_high');
		expect(problem('nio tusen')).toBe('invalid');
	});

	it('knows half a room from other wrong numbers', () => {
		const result = parseSearchForm(searchForm({ rooms_min: '2,5', rooms_max: '40' }));
		expect(result).toMatchObject({ errors: { rooms_min: 'half', rooms_max: 'invalid' } });
	});

	it('rejects values outside the allowed limits', () => {
		const result = parseAlertForm(
			alertForm({ alert_threshold: '101', quiet_hours_start: '25:00' })
		);
		expect(result).toEqual({
			ok: false,
			errors: { alert_threshold: 'invalid', quiet_hours_start: 'invalid' },
			// The rest is saved all the same.
			value: {
				quiet_hours_end: '07:00',
				reminder_hours_before: [24, 2],
				reminder_saved_days: 3,
				reminder_follow_up_days: 7,
				digest_mode: 'off',
				digest_time: '08:00',
				notify_status_changes: 'all',
				notify_notes: true
			}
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
			weight_commute: '2',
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
			weight_move_in: 5,
			weight_commute: 2
		});
	});

	it('rejects weights outside 0 to 10 or missing ones', () => {
		expect(parseWeightsForm(weightsForm({ weight_price: '11' }))).toBeNull();
		expect(parseWeightsForm(weightsForm({ weight_size: '-1' }))).toBeNull();
		expect(parseWeightsForm(weightsForm({ weight_outdoor: '' }))).toBeNull();
	});
});
