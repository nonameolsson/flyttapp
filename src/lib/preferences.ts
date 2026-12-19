import { formText as text } from '#lib/form.ts';
import type { Language, UserPreferences } from '#lib/supabase/database.types.ts';

/** The settings a user can change on the settings page. */
export type SettingsInput = {
	display_name: string | null;
	language: Language;
	preferences: Pick<
		UserPreferences,
		| 'rent_min'
		| 'rent_max'
		| 'over_budget_pct'
		| 'include_utilities'
		| 'radius_km'
		| 'rooms_min'
		| 'rooms_max'
		| 'target_move_in'
		| 'alert_threshold'
		| 'quiet_hours_start'
		| 'quiet_hours_end'
	>;
};

export type SettingsErrors = Partial<
	Record<keyof SettingsInput['preferences'] | 'display_name', true>
>;

export type ParsedSettings =
	{ ok: true; value: SettingsInput } | { ok: false; errors: SettingsErrors };

function integer(form: FormData, name: string, min: number, max: number): number | null {
	const raw = text(form, name);
	if (!/^-?\d+$/.test(raw)) return null;
	const value = Number(raw);
	return value >= min && value <= max ? value : null;
}

function decimal(form: FormData, name: string, min: number, max: number): number | null {
	const raw = text(form, name).replace(',', '.');
	if (!/^\d+(\.\d+)?$/.test(raw)) return null;
	const value = Math.round(Number(raw) * 10) / 10;
	return value >= min && value <= max ? value : null;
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
 * Reads and checks the settings form. Limits match the checks in the
 * user_preferences table, so the database never sees an invalid value.
 */
export function parseSettingsForm(form: FormData): ParsedSettings {
	const errors: SettingsErrors = {};

	const displayName = text(form, 'display_name');
	if (displayName.length > 100) errors.display_name = true;

	const language: Language = text(form, 'language') === 'en' ? 'en' : 'sv';

	const rent_min = integer(form, 'rent_min', 0, 1_000_000);
	const rent_max = integer(form, 'rent_max', 0, 1_000_000);
	const over_budget_pct = integer(form, 'over_budget_pct', 0, 100);
	const radius_km = decimal(form, 'radius_km', 0.5, 200);
	const rooms_min = integer(form, 'rooms_min', 1, 20);
	const rooms_max = integer(form, 'rooms_max', 1, 20);
	const target_move_in = date(form, 'target_move_in');
	const alert_threshold = integer(form, 'alert_threshold', 0, 100);
	const quiet_hours_start = time(form, 'quiet_hours_start');
	const quiet_hours_end = time(form, 'quiet_hours_end');

	if (rent_min === null) errors.rent_min = true;
	if (rent_max === null || (rent_min !== null && rent_max < rent_min)) errors.rent_max = true;
	if (over_budget_pct === null) errors.over_budget_pct = true;
	if (radius_km === null) errors.radius_km = true;
	if (rooms_min === null) errors.rooms_min = true;
	if (rooms_max === null || (rooms_min !== null && rooms_max < rooms_min)) errors.rooms_max = true;
	if (target_move_in === undefined) errors.target_move_in = true;
	if (alert_threshold === null) errors.alert_threshold = true;
	if (quiet_hours_start === null) errors.quiet_hours_start = true;
	if (quiet_hours_end === null) errors.quiet_hours_end = true;

	if (Object.keys(errors).length > 0) return { ok: false, errors };

	return {
		ok: true,
		value: {
			display_name: displayName === '' ? null : displayName,
			language,
			preferences: {
				rent_min: rent_min!,
				rent_max: rent_max!,
				over_budget_pct: over_budget_pct!,
				include_utilities: form.get('include_utilities') === 'on',
				radius_km: radius_km!,
				rooms_min: rooms_min!,
				rooms_max: rooms_max!,
				target_move_in: target_move_in!,
				alert_threshold: alert_threshold!,
				quiet_hours_start: quiet_hours_start!,
				quiet_hours_end: quiet_hours_end!
			}
		}
	};
}

/** The slider weights a user can change on the listing feed (spec 6). */
export const WEIGHT_FIELDS = [
	'weight_price',
	'weight_size',
	'weight_freshness',
	'weight_condition',
	'weight_outdoor',
	'weight_distance',
	'weight_move_in'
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
