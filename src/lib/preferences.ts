import { FOLLOW_UP_DAY_OPTIONS } from '#lib/follow-up.ts';
import { formText as text } from '#lib/form.ts';
import type {
	DigestMode,
	Language,
	SecondHandWish,
	StatusChangesMode,
	UserPreferences
} from '#lib/supabase/database.types.ts';
import { isBlank, decimalNumber, wholeNumber, type TypedUnit } from '#lib/typed-number.ts';

/** The search wishes a user sets on the Sökning page (spec 7.2). */
export type SearchInput = Pick<
	UserPreferences,
	| 'rent_min'
	| 'rent_max'
	| 'over_budget_pct'
	| 'include_utilities'
	| 'radius_km'
	| 'rooms_min'
	| 'rooms_max'
	| 'target_move_in'
>;

/**
 * Whether second-hand homes count (spec 6). The setup wizard does not ask, so
 * a form without the question changes nothing.
 */
export type SecondHandInput = Pick<UserPreferences, 'second_hand' | 'second_hand_min_months'>;

export const SECOND_HAND_WISHES = [
	'yes',
	'no',
	'min_months'
] as const satisfies readonly SecondHandWish[];

/** The alert and reminder settings a user sets under Settings > Notifications (spec 7.4, 7.7). */
export type AlertInput = Pick<
	UserPreferences,
	| 'alert_threshold'
	| 'quiet_hours_start'
	| 'quiet_hours_end'
	| 'reminder_hours_before'
	| 'reminder_saved_days'
	| 'reminder_follow_up_days'
	| 'digest_mode'
	| 'digest_time'
	| 'notify_status_changes'
	| 'notify_notes'
>;

/** Every field either of the two forms holds. */
export type SettingsInput = SearchInput & SecondHandInput & AlertInput;

/**
 * Why a field was rejected: `invalid` (not a value in the allowed range) or
 * `below_min` (a range's maximum is below its minimum).
 */
export type SettingsProblem =
	| 'invalid'
	| 'below_min'
	/** Nothing typed, over the limit (rents), or half a room: each has its own advice. */
	| 'empty'
	| 'too_high'
	| 'half';

export type SettingsErrors = Partial<Record<keyof SettingsInput, SettingsProblem>>;

/** A field that is wrong does not hold back the others: `value` has those that can be saved. */
export type ParsedSearch =
	| { ok: true; value: SearchInput & Partial<SecondHandInput> }
	| { ok: false; errors: SettingsErrors; value: Partial<SearchInput & SecondHandInput> };
export type ParsedAlerts =
	| { ok: true; value: AlertInput }
	| { ok: false; errors: SettingsErrors; value: Partial<AlertInput> };

/** The profile part of the settings page: name and language. */
export type ProfileInput = { display_name: string | null; language: Language };

export type ParsedProfile = { ok: true; value: ProfileInput } | { ok: false };

/** Limits for the settings fields; they match the checks in the user_preferences table. */
export const SETTINGS_LIMITS = {
	rent: { min: 0, max: 1_000_000 },
	over_budget_pct: { min: 0, max: 100 },
	radius_km: { min: 0.5, max: 200 },
	rooms: { min: 1, max: 20 },
	second_hand_min_months: { min: 1, max: 24 },
	alert_threshold: { min: 0, max: 100 },
	display_name: { max: 100 }
} as const;

/** Hours before a last application day or viewing a member can be reminded (spec 7.7). */
export const REMINDER_HOUR_OPTIONS = [48, 24, 6, 2, 1] as const;

/** The daily digest (spec 7.4): none, instead of alerts, or next to them. */
export const DIGEST_MODES = ['off', 'only', 'with_alerts'] as const satisfies readonly DigestMode[];

/** What to be told of the other member's changes, in the order the settings page shows. */
export const STATUS_CHANGES_MODES = [
	'all',
	'important',
	'off'
] as const satisfies readonly StatusChangesMode[];

/** Days a listing can stay only saved before a reminder; 0 is off (spec 7.7). */
export const REMINDER_DAY_OPTIONS = [0, 1, 2, 3, 5, 7, 14] as const;

/** A whole number within the limits, as people type it ("11 000 kr", "10%"). */
function integer(
	form: FormData,
	name: string,
	min: number,
	max: number,
	unit: TypedUnit = 'none'
): number | null {
	const value = wholeNumber(text(form, name), unit);
	return value !== null && value >= min && value <= max ? value : null;
}

function decimal(
	form: FormData,
	name: string,
	min: number,
	max: number,
	unit: TypedUnit = 'none'
): number | null {
	const typed = decimalNumber(text(form, name), unit);
	if (typed === null) return null;
	const value = Math.round(typed * 10) / 10;
	return value >= min && value <= max ? value : null;
}

/** What is wrong with a rent that `integer()` refused. */
function rentProblem(form: FormData, name: string): SettingsProblem {
	const typed = text(form, name);
	if (isBlank(typed)) return 'empty';
	return (wholeNumber(typed, 'money') ?? 0) > SETTINGS_LIMITS.rent.max ? 'too_high' : 'invalid';
}

/** What is wrong with a number of rooms: ads say "2,5", the app counts whole ones. */
function roomsProblem(form: FormData, name: string): SettingsProblem {
	const typed = decimalNumber(text(form, name), 'rooms');
	return typed !== null && typed % 1 !== 0 ? 'half' : 'invalid';
}

function time(form: FormData, name: string): string | null {
	const raw = text(form, name);
	return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : null;
}

function date(form: FormData, name: string): string | null | undefined {
	const raw = text(form, name);
	if (raw === '') return null;
	if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
	return Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) ? undefined : raw;
}

/**
 * Reads and checks the search wishes. Limits match the checks in the
 * user_preferences table, so the database never sees an invalid value. A wrong
 * field is left out of `value`, and the others can be saved. Only the
 * search form holds `include_utilities`, a checkbox that is absent when off, so
 * the alert form must not read it.
 */
export function parseSearchForm(form: FormData): ParsedSearch {
	const errors: SettingsErrors = {};
	const { rent, rooms } = SETTINGS_LIMITS;

	const rent_min = integer(form, 'rent_min', rent.min, rent.max, 'money');
	const rent_max = integer(form, 'rent_max', rent.min, rent.max, 'money');
	const over_budget_pct = integer(form, 'over_budget_pct', 0, 100, 'percent');
	const radius_km = decimal(form, 'radius_km', 0.5, 200, 'km');
	const rooms_min = integer(form, 'rooms_min', rooms.min, rooms.max, 'rooms');
	const rooms_max = integer(form, 'rooms_max', rooms.min, rooms.max, 'rooms');
	const target_move_in = date(form, 'target_move_in');

	if (rent_min === null) errors.rent_min = rentProblem(form, 'rent_min');
	if (rent_max === null) errors.rent_max = rentProblem(form, 'rent_max');
	else if (rent_min !== null && rent_max < rent_min) errors.rent_max = 'below_min';
	if (over_budget_pct === null) errors.over_budget_pct = 'invalid';
	if (radius_km === null) errors.radius_km = 'invalid';
	if (rooms_min === null) errors.rooms_min = roomsProblem(form, 'rooms_min');
	if (rooms_max === null) errors.rooms_max = roomsProblem(form, 'rooms_max');
	else if (rooms_min !== null && rooms_max < rooms_min) errors.rooms_max = 'below_min';
	if (target_move_in === undefined) errors.target_move_in = 'invalid';

	const second: Partial<SecondHandInput> = {};
	if (form.has('second_hand')) {
		const answer = text(form, 'second_hand');
		const wish = SECOND_HAND_WISHES.find((value) => value === answer);
		const limits = SETTINGS_LIMITS.second_hand_min_months;
		const months = integer(form, 'second_hand_min_months', limits.min, limits.max);
		if (wish) second.second_hand = wish;
		else errors.second_hand = 'invalid';
		// Under another answer the number plays no part: a bad one is left as saved.
		if (months !== null) second.second_hand_min_months = months;
		else if (wish === 'min_months') errors.second_hand_min_months = 'invalid';
	}

	const value: SearchInput & Partial<SecondHandInput> = {
		rent_min: rent_min!,
		rent_max: rent_max!,
		over_budget_pct: over_budget_pct!,
		include_utilities: form.get('include_utilities') === 'on',
		radius_km: radius_km!,
		rooms_min: rooms_min!,
		rooms_max: rooms_max!,
		target_move_in: target_move_in!,
		...second
	};
	if (Object.keys(errors).length === 0) return { ok: true, value };

	// The two ends of a range wait for each other: one of them saved alone could
	// pass the saved other end, which the table refuses.
	const held = new Set(Object.keys(errors));
	for (const pair of [
		['rent_min', 'rent_max'],
		['rooms_min', 'rooms_max']
	]) {
		if (pair.some((field) => held.has(field))) pair.forEach((field) => held.add(field));
	}
	// "At least" saved without its number would count with an old one.
	if (held.has('second_hand_min_months')) held.add('second_hand');
	const valid = Object.entries(value).filter(([field]) => !held.has(field));
	return { ok: false, errors, value: Object.fromEntries(valid) };
}

/**
 * Reads and checks the alert threshold, quiet hours, reminders and whether to
 * tell about the other member's changes (a checkbox, absent when off).
 */
export function parseAlertForm(form: FormData): ParsedAlerts {
	const errors: SettingsErrors = {};

	const alert_threshold = integer(form, 'alert_threshold', 0, 100);
	// Without quiet hours both times are the same (`isQuietTime()`), whatever the fields hold.
	const quiet = form.getAll('quiet_hours');
	const noQuiet = quiet.length > 0 && !quiet.includes('on');
	const quiet_hours_start = noQuiet ? '00:00' : time(form, 'quiet_hours_start');
	const quiet_hours_end = noQuiet ? '00:00' : time(form, 'quiet_hours_end');
	const hourValues = form.getAll('reminder_hours_before').map(String);
	const reminder_hours_before = REMINDER_HOUR_OPTIONS.filter((hours) =>
		hourValues.includes(String(hours))
	);
	const savedDays = text(form, 'reminder_saved_days');
	const reminder_saved_days =
		(REMINDER_DAY_OPTIONS as readonly number[]).includes(Number(savedDays)) &&
		/^\d+$/.test(savedDays)
			? Number(savedDays)
			: null;
	const followUpDays = text(form, 'reminder_follow_up_days');
	const reminder_follow_up_days =
		FOLLOW_UP_DAY_OPTIONS.find((days) => String(days) === followUpDays) ?? null;
	const modeValue = text(form, 'digest_mode');
	const digest_mode = (DIGEST_MODES as readonly string[]).includes(modeValue)
		? (modeValue as DigestMode)
		: null;
	const digest_time = time(form, 'digest_time');
	const changesValue = text(form, 'notify_status_changes');
	const notify_status_changes = STATUS_CHANGES_MODES.find((mode) => mode === changesValue) ?? null;
	// A hidden "off" comes before the box's "on", so an unticked box is told
	// apart from a form without the setting.
	const noteValues = form.getAll('notify_notes');

	if (alert_threshold === null) errors.alert_threshold = 'invalid';
	if (quiet_hours_start === null) errors.quiet_hours_start = 'invalid';
	if (quiet_hours_end === null) errors.quiet_hours_end = 'invalid';
	if (hourValues.length !== reminder_hours_before.length) errors.reminder_hours_before = 'invalid';
	if (reminder_saved_days === null) errors.reminder_saved_days = 'invalid';
	if (reminder_follow_up_days === null) errors.reminder_follow_up_days = 'invalid';
	if (digest_mode === null) errors.digest_mode = 'invalid';
	if (digest_time === null) errors.digest_time = 'invalid';
	if (notify_status_changes === null) errors.notify_status_changes = 'invalid';
	if (noteValues.length === 0) errors.notify_notes = 'invalid';

	const value: AlertInput = {
		alert_threshold: alert_threshold!,
		quiet_hours_start: quiet_hours_start!,
		quiet_hours_end: quiet_hours_end!,
		reminder_hours_before: [...reminder_hours_before],
		reminder_saved_days: reminder_saved_days!,
		reminder_follow_up_days: reminder_follow_up_days!,
		digest_mode: digest_mode!,
		digest_time: digest_time!,
		notify_status_changes: notify_status_changes!,
		notify_notes: noteValues.includes('on')
	};
	if (Object.keys(errors).length === 0) return { ok: true, value };

	const valid = Object.entries(value).filter(([field]) => !(field in errors));
	return { ok: false, errors, value: Object.fromEntries(valid) };
}

/** Reads the profile form. The language saves on its own so it can always change. */
export function parseProfileForm(form: FormData): ParsedProfile {
	const displayName = text(form, 'display_name');
	if (displayName.length > SETTINGS_LIMITS.display_name.max) return { ok: false };
	const language: Language = text(form, 'language') === 'en' ? 'en' : 'sv';
	return { ok: true, value: { display_name: displayName === '' ? null : displayName, language } };
}

/** The slider weights a user can change on the listing feed (spec 6). */
export const WEIGHT_FIELDS = [
	'weight_price',
	'weight_size',
	'weight_freshness',
	'weight_condition',
	'weight_outdoor',
	'weight_distance',
	'weight_move_in',
	'weight_commute'
] as const;

export type WeightField = (typeof WEIGHT_FIELDS)[number];
export type Weights = Record<WeightField, number>;

/** Reads the slider form; every weight must be a whole number from 0 to 10. */
export function parseWeightsForm(form: FormData): Weights | null {
	const weights = {} as Weights;
	for (const field of WEIGHT_FIELDS) {
		const value = integer(form, field, 0, 10);
		if (value === null) return null;
		weights[field] = value;
	}
	return weights;
}
