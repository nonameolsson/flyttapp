import { formText } from '#lib/form.ts';
import { isDay } from '#lib/listings/status.ts';
import { formatCoordinates, suggestQasaArea, type AreaCenter } from '#lib/area.ts';
import { inMunicipality, viaBoio, type Landlord } from '#lib/landlords.ts';
import type { UserPreferences } from '#lib/supabase/database.types.ts';

/**
 * The first-run setup wizard (spec 7.1): a few short steps that take a new
 * member from sign-up to a feed of scored listings from their own town.
 *
 * The person who creates the household says first whether they are looking for
 * a home or have found one. Looking, they answer five steps, and the town is
 * required: without it nothing is fetched. Having found one, they give its
 * address in place of the town and the wishes. Someone invited into a household
 * answers two or three: their wishes are asked for only while the household has
 * no home under way. Everything else is skippable and has a default.
 */
export type WizardStep = 'household' | 'name' | 'town' | 'home' | 'new_home' | 'invite' | 'device';

export const LOOKING_STEPS: readonly WizardStep[] = [
	'household',
	'town',
	'home',
	'invite',
	'device'
];
export const FOUND_STEPS: readonly WizardStep[] = ['household', 'new_home', 'invite', 'device'];

/**
 * What the founder answered about where they are in the move, until the new
 * home or the town is saved and says so itself: 'found' or 'looking'.
 */
export const PLACE_COOKIE = 'onboarding_place';
export type Place = 'looking' | 'found';
/**
 * Set on this device when a member who finished the wizard opens it again
 * from Settings > Account (a replay). Their `profile.onboarded_at` stays
 * set, so the app keeps working on every other device; the cookie only lets
 * this device into the wizard and offers a way back. Cleared when they
 * leave it. A new member never has it, so their wizard has no way around
 * the steps.
 */
export const RESTART_COOKIE = 'onboarding_restart';

/** Steps that must be answered before the member may go past them. */
const REQUIRED: ReadonlySet<WizardStep> = new Set(['household', 'town', 'new_home']);

export type WizardState = {
	/** Whether the member has a household yet. */
	hasHousehold: boolean;
	/** Whether the member created the household (or has none yet, so will). */
	founder: boolean;
	/** How many search areas the household has. */
	areas: number;
	/** The member's own name, when set. */
	displayName: string | null;
	/** The household has signed for a home it has not finished moving to. */
	signed: boolean;
	/** How many homes the household has saved, applied for or further on. */
	underWay: number;
	/** What the founder has answered; null when they have not, or not lately. */
	place: Place | null;
};

/**
 * Whether the founder's way is that of a home already found. Their answer wins
 * while it is kept; after that, a signed home and no town says the same.
 */
export function hasFound(state: Pick<WizardState, 'signed' | 'areas' | 'place'>): boolean {
	return state.place ? state.place === 'found' : state.signed && state.areas === 0;
}

/**
 * Whether the member takes the founder's steps (household, town, invite):
 * they created the household, or its creator is no longer in it, so the
 * member who stayed looks after it now.
 */
export function isFounder(
	createdBy: string | null,
	me: string,
	memberIds: readonly string[]
): boolean {
	return createdBy === me || createdBy === null || !memberIds.includes(createdBy);
}

export function wizardSteps(
	state: Pick<WizardState, 'founder' | 'signed' | 'areas' | 'place' | 'underWay'>
): readonly WizardStep[] {
	if (state.founder) return hasFound(state) ? FOUND_STEPS : LOOKING_STEPS;
	return state.signed || state.underWay > 0 ? ['name', 'device'] : ['name', 'home', 'device'];
}

/** Where the finished wizard leads: to what the household is in the middle of. */
export function startPage(
	state: Pick<WizardState, 'signed' | 'underWay'>
): 'move' | 'ongoing' | 'feed' {
	if (state.signed) return 'move';
	return state.underWay > 0 ? 'ongoing' : 'feed';
}

/** Whether a step has been answered, as far as the data can tell. */
function answered(step: WizardStep, state: WizardState): boolean {
	switch (step) {
		case 'household':
			return state.hasHousehold;
		case 'town':
			return state.areas > 0;
		case 'new_home':
			return state.signed;
		case 'name':
			return (state.displayName ?? '').trim() !== '';
		default:
			// Wishes, the invitation and the device have defaults or can wait.
			return false;
	}
}

/**
 * The step a member lands on when they open the wizard without asking for
 * one: the first required step not yet answered, else the first step after
 * the ones the data shows as answered. Coming back after closing the tab
 * picks up about where they left.
 */
export function firstStep(state: WizardState): WizardStep {
	const steps = wizardSteps(state);
	for (const step of steps) {
		if (!answered(step, state)) return step;
	}
	return steps[steps.length - 1];
}

/**
 * The step to show for an address: the asked-for step, unless a required step
 * before it is still unanswered, in which case that one. An unknown step
 * gives the first step.
 */
export function currentStep(state: WizardState, asked: string | null): WizardStep {
	const steps = wizardSteps(state);
	const start = firstStep(state);
	const index = steps.indexOf(asked as WizardStep);
	if (index < 0) return start;
	const blocker = steps.findIndex((step) => REQUIRED.has(step) && !answered(step, state));
	if (blocker >= 0 && index > blocker) return steps[blocker];
	return steps[index];
}

/** The step after this one, or null after the last. */
export function nextStep(steps: readonly WizardStep[], step: WizardStep): WizardStep | null {
	const index = steps.indexOf(step);
	return index >= 0 && index < steps.length - 1 ? steps[index + 1] : null;
}

/** The step before this one, or null on the first. */
export function previousStep(steps: readonly WizardStep[], step: WizardStep): WizardStep | null {
	const index = steps.indexOf(step);
	return index > 0 ? steps[index - 1] : null;
}

export function isOptional(step: WizardStep): boolean {
	return !REQUIRED.has(step) && step !== 'name';
}

/**
 * Whether a step offers Skip: an optional step, or a required one the data
 * already answers (a replay, or coming back with Back), which a member can
 * keep as it is without saving it again.
 */
export function canSkip(step: WizardStep, state: WizardState): boolean {
	return isOptional(step) || answered(step, state);
}

/** What `parseNewHome()` refuses: no address, one too long, or a date that is none. */
export type NewHomeErrors = { address?: 'required' | 'too_long'; move_in_on?: 'date' };

export const MAX_ADDRESS_CHARS = 300;

/** The home they have found: its address, and the move-in day once it is known. */
export function parseNewHome(
	form: FormData
):
	| { ok: true; value: { address: string; available_from: string | null } }
	| { ok: false; errors: NewHomeErrors } {
	const address = formText(form, 'address');
	const day = formText(form, 'move_in_on');
	const errors: NewHomeErrors = {};
	if (address === '') errors.address = 'required';
	else if (address.length > MAX_ADDRESS_CHARS) errors.address = 'too_long';
	if (day !== '' && !isDay(day)) errors.move_in_on = 'date';
	if (Object.keys(errors).length > 0) return { ok: false, errors };
	return { ok: true, value: { address, available_from: day || null } };
}

/**
 * The search-area form for the town step, in the shape `parseAreaForm()`
 * reads, so the rules stay in one place. Qasa is on with the area suggested
 * from the name, and the catalog's local landlords in the town's
 * municipality are turned on, as when a town is picked on the areas page.
 * Landlords on Boio come through Boio for every area, so they are left out.
 */
export function townAreaForm(
	input: { name: string; center: AreaCenter | string; townId: number | null; municipality: string },
	catalog: readonly Landlord[]
): FormData {
	const form = new FormData();
	form.set('name', input.name);
	form.set(
		'center',
		typeof input.center === 'string' ? input.center : formatCoordinates(input.center)
	);
	if (suggestQasaArea(input.name)) {
		form.set('qasa', 'on');
		form.set('qasa_area', '');
	}
	for (const landlord of localLandlords(catalog, input.municipality)) {
		form.append('landlords', landlord.id);
	}
	if (input.townId !== null) form.set('town_id', String(input.townId));
	return form;
}

/** The catalog's own (non-Boio) landlords in a municipality, by name. */
export function localLandlords(catalog: readonly Landlord[], municipality: string): Landlord[] {
	if (municipality.trim() === '') return [];
	return catalog
		.filter((l) => !viaBoio(l) && inMunicipality(l, municipality))
		.sort((a, b) => a.name.localeCompare(b.name, 'sv'));
}

export type HomeWishes = {
	rent_max: string;
	rooms_min: string;
	target_move_in: string;
};

type SearchPreferences = Pick<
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
 * Search fields the wizard does not show, set when a member used a proposal
 * from a description (issue #158); `include_utilities` is 'on' or ''.
 */
export const EXTRA_HOME_FIELDS = [
	'rent_min',
	'over_budget_pct',
	'include_utilities',
	'radius_km',
	'rooms_max'
] as const;

export type ExtraHomeField = (typeof EXTRA_HOME_FIELDS)[number];

/** The extra fields a form holds, as sent. */
export function extraHomeFields(form: FormData): Partial<Record<ExtraHomeField, string>> {
	const extra: Partial<Record<ExtraHomeField, string>> = {};
	for (const field of EXTRA_HOME_FIELDS) {
		const value = form.get(field);
		if (typeof value === 'string') extra[field] = value.trim();
	}
	return extra;
}

/**
 * The full search-wishes form for `parseSearchForm()`, from the member's
 * saved wishes with the wizard's answers on top, and any extra fields a
 * used description set. The lowest rent and the most rooms move with them
 * where needed, so the pair stays in order.
 */
export function homeSearchForm(
	saved: SearchPreferences,
	wishes: HomeWishes,
	extra: Partial<Record<ExtraHomeField, string>> = {},
	secondHand: { second_hand: string; second_hand_min_months: string } | null = null
): FormData {
	const rentMax = Number(wishes.rent_max);
	const roomsMin = Number(wishes.rooms_min);
	const rentMin = extra.rent_min !== undefined ? Number(extra.rent_min) : saved.rent_min;
	const roomsMax = extra.rooms_max !== undefined ? Number(extra.rooms_max) : saved.rooms_max;
	const form = new FormData();
	form.set(
		'rent_min',
		Number.isFinite(rentMax) && wishes.rent_max !== '' && Number.isFinite(rentMin)
			? String(Math.min(rentMin, rentMax))
			: (extra.rent_min ?? String(saved.rent_min))
	);
	form.set('rent_max', wishes.rent_max);
	form.set('over_budget_pct', extra.over_budget_pct ?? String(saved.over_budget_pct));
	const utilities =
		extra.include_utilities !== undefined
			? extra.include_utilities === 'on'
			: saved.include_utilities;
	if (utilities) form.set('include_utilities', 'on');
	form.set('radius_km', extra.radius_km ?? String(saved.radius_km));
	form.set('rooms_min', wishes.rooms_min);
	form.set(
		'rooms_max',
		Number.isFinite(roomsMin) && wishes.rooms_min !== '' && Number.isFinite(roomsMax)
			? String(Math.max(roomsMax, roomsMin))
			: (extra.rooms_max ?? String(saved.rooms_max))
	);
	form.set('target_move_in', wishes.target_move_in);
	for (const [field, answer] of Object.entries(secondHand ?? {})) form.set(field, answer);
	return form;
}
