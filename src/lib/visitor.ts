import { formText } from '#lib/form.ts';
import { SETTINGS_LIMITS } from '#lib/preferences.ts';
import {
	scoreListing,
	type ScoredListing,
	type ScoringListing,
	type ScoringPreferences
} from '#lib/scoring.ts';
import { parseTownId } from '#lib/towns.ts';
import { decimalNumber, wholeNumber } from '#lib/typed-number.ts';
import type { FetchedSourceName, ListingType } from '#lib/supabase/database.types.ts';

/**
 * The public page (spec 7.22), for people who are not signed in: the sentence
 * a visitor fills in, and the made-up homes it scores. The answers follow the
 * visitor into the setup wizard (`src/lib/server/visitor-wishes.ts`).
 */
export type VisitorWishes = {
	/** The town as typed or picked; empty when left out. */
	town: string;
	/** The picked town's id, or null when it was only typed. */
	townId: number | null;
	roomsMin: number;
	rentMax: number;
	/** The page's sliders, each 0 to 10. */
	weights: VisitorWeights;
};

/** What the sentence says before anything is changed: the app's own defaults (spec 4). */
export const VISITOR_DEFAULTS = { roomsMin: 2, rentMax: 10_000 } as const;

/** The rooms the sentence offers; the wizard takes any number. */
export const ROOM_CHOICES = [1, 2, 3, 4, 5, 6] as const;

/** No home is let for less than this a month: "10" is someone who thinks in thousands. */
export const RENT_MIN = 500;

/** A typed rent, or null when it cannot be one. */
export function visitorRent(raw: string): number | null {
	const rent = wholeNumber(raw, 'money');
	return rent !== null && rent >= RENT_MIN && rent <= SETTINGS_LIMITS.rent.max ? rent : null;
}

/** What is wrong with a typed rent, so that the page can say what to do about it. */
export type RentProblem =
	{ kind: 'low'; typed: number; meant: number | null } | { kind: 'high' } | { kind: 'unreadable' };

export function rentProblem(raw: string): RentProblem | null {
	if (visitorRent(raw) !== null) return null;
	const rent = wholeNumber(raw, 'money');
	if (rent === null) return { kind: 'unreadable' };
	if (rent > SETTINGS_LIMITS.rent.max) return { kind: 'high' };
	// "10" is ten thousand to someone who thinks in thousands; "400" can be anything.
	return { kind: 'low', typed: rent, meant: rent >= 1 && rent < 100 ? rent * 1000 : null };
}

/** The fewest rooms, or the page's own when it is not a whole number the wizard would take. */
export function visitorRooms(raw: string): number {
	const rooms = decimalNumber(raw, 'rooms');
	const { min, max } = SETTINGS_LIMITS.rooms;
	return rooms !== null && Number.isInteger(rooms) && rooms >= min && rooms <= max
		? rooms
		: VISITOR_DEFAULTS.roomsMin;
}

/** Reads the sentence. Only a wrong rent stops it; a town can wait for the wizard. */
export function parseVisitorForm(
	form: FormData
): { ok: true; value: VisitorWishes } | { ok: false } {
	const rentMax = visitorRent(formText(form, 'rent_max'));
	if (rentMax === null) return { ok: false };
	const town = formText(form, 'name').slice(0, 100);
	return {
		ok: true,
		value: {
			town,
			townId: town === '' ? null : parseTownId(form.get('town_id')),
			roomsMin: visitorRooms(formText(form, 'rooms_min')),
			rentMax,
			weights: parseVisitorWeights(form)
		}
	};
}

/** The sliders as sent; one that is missing or wrong stands where the page put it. */
export function parseVisitorWeights(form: FormData): VisitorWeights {
	const weights = { ...EVEN_WEIGHTS };
	for (const factor of VISITOR_FACTORS) {
		const raw = formText(form, `weight_${factor}`);
		if (/^\d{1,2}$/.test(raw) && Number(raw) <= 10) weights[factor] = Number(raw);
	}
	return weights;
}

/** The sliders as form fields, by the names the app's own forms use. */
export function weightFields(weights: VisitorWeights): [string, string][] {
	return VISITOR_FACTORS.map((factor) => [`weight_${factor}`, String(weights[factor])]);
}

/** Whether nobody has moved a slider. */
export const isEven = (weights: VisitorWeights): boolean =>
	VISITOR_FACTORS.every((factor) => weights[factor] === EVEN_WEIGHTS[factor]);

/** Whether the search still says only what the page wrote in it. */
export function isUntouched({ town, roomsMin, rentMax, weights }: VisitorWishes): boolean {
	return (
		town === '' &&
		roomsMin === VISITOR_DEFAULTS.roomsMin &&
		rentMax === VISITOR_DEFAULTS.rentMax &&
		isEven(weights)
	);
}

/** The wishes as kept in a cookie. */
export function wishesText({ town, townId, roomsMin, rentMax, weights }: VisitorWishes): string {
	return new URLSearchParams({
		name: town,
		town_id: townId === null ? '' : String(townId),
		rooms_min: String(roomsMin),
		rent_max: String(rentMax),
		...Object.fromEntries(weightFields(weights))
	}).toString();
}

/** Reads the cookie back by the form's own rules: a visitor can change it. */
export function parseWishesText(text: string | undefined): VisitorWishes | null {
	if (!text) return null;
	const form = new FormData();
	for (const [name, value] of new URLSearchParams(text)) form.set(name, value);
	const parsed = parseVisitorForm(form);
	return parsed.ok ? parsed.value : null;
}

/** The sliders the page shows, six of the app's eight. */
export const VISITOR_FACTORS = [
	'price',
	'size',
	'condition',
	'outdoor',
	'distance',
	'freshness'
] as const;
export type VisitorFactor = (typeof VISITOR_FACTORS)[number];
export type VisitorWeights = Record<VisitorFactor, number>;

export const EVEN_WEIGHTS: VisitorWeights = {
	price: 5,
	size: 5,
	condition: 5,
	outdoor: 5,
	distance: 5,
	freshness: 5
};

/** A new member's settings, with the visitor's answers on top. */
function visitorPreferences(
	{ roomsMin, rentMax }: Pick<VisitorWishes, 'roomsMin' | 'rentMax'>,
	weights: VisitorWeights
): ScoringPreferences {
	return {
		weight_price: weights.price,
		weight_size: weights.size,
		weight_condition: weights.condition,
		weight_outdoor: weights.outdoor,
		weight_distance: weights.distance,
		weight_freshness: weights.freshness,
		weight_move_in: 0,
		weight_commute: 0,
		commute_target_min: 15,
		commute_max_min: 45,
		// In step with the rents below a new member's highest, so that a low one scores alike.
		rent_min: Math.min(8000, rentMax * 0.8),
		rent_max: rentMax,
		over_budget_pct: 10,
		include_utilities: true,
		radius_km: 15,
		rooms_min: roomsMin,
		rooms_max: Math.max(4, roomsMin),
		target_move_in: null,
		second_hand: 'yes',
		second_hand_min_months: 12
	};
}

/** In `LANDLORD_PLACES`: too many to name on a sign. */
export const SEVERAL_TOWNS = '*';

/**
 * Where a landlord the app reads directly lets homes, for its sign: a town, or
 * null when its name says it already. The catalog in the database has them all;
 * a visitor only needs to see whether a name is from their part of the country.
 */
export const LANDLORD_PLACES: Record<Exclude<FetchedSourceName, 'qasa' | 'boio'>, string | null> = {
	simrishamns_bostader: null,
	mkb_fastighets_ab: 'Malmö',
	hkm: 'Simrishamn',
	stangastaden: 'Linköping',
	stena_fastigheter: SEVERAL_TOWNS,
	thule_fastigheter: SEVERAL_TOWNS,
	telge_bostader: 'Södertälje',
	sollentunahem: null,
	sveafastigheter: SEVERAL_TOWNS,
	balder: SEVERAL_TOWNS,
	bostadsformedlingen_stockholm: 'Stockholm'
};

export type ExampleHome = {
	id: string;
	/** A street every town has, so that no example claims to be a real home. */
	address: string;
	type: ListingType;
	rent: number;
	rooms: number;
	size: number;
	km: number;
	daysOld: number;
	condition: ScoringListing['condition'];
	balcony: boolean;
	garden: boolean;
};

/**
 * Made up, and said to be so beside them. Each is best at something else, so
 * that a slider changes which one comes first (visitor.spec.ts checks it).
 */
export const EXAMPLE_HOMES: readonly ExampleHome[] = [
	{
		id: 'storgatan',
		address: 'Storgatan 4',
		type: 'apartment',
		rent: 9200,
		rooms: 3,
		size: 71,
		km: 0.6,
		daysOld: 2,
		condition: 'good',
		balcony: false,
		garden: false
	},
	{
		id: 'parkvagen',
		address: 'Parkvägen 12',
		type: 'apartment',
		rent: 7400,
		rooms: 2,
		size: 56,
		km: 2.4,
		daysOld: 0,
		condition: 0.5,
		balcony: false,
		garden: false
	},
	{
		id: 'skolgatan',
		address: 'Skolgatan 27',
		type: 'house',
		rent: 10_700,
		rooms: 4,
		size: 92,
		km: 6,
		daysOld: 5,
		condition: 0.6,
		balcony: false,
		garden: true
	}
];

/** The rent from which the examples keep their own: the dearest is then just over budget. */
const OWN_RENTS_FROM = 9750;

/**
 * The examples as this visitor meets them. A lower budget lowers their rents in
 * step and a wish for more than four rooms makes them larger, so that there is always
 * something to compare; they are made up anyway.
 */
export function examplesFor({
	roomsMin,
	rentMax
}: Pick<VisitorWishes, 'roomsMin' | 'rentMax'>): ExampleHome[] {
	const share = Math.min(1, rentMax / OWN_RENTS_FROM);
	// Someone who needs five rooms meets homes that size, not three that are too small.
	const more = Math.max(0, roomsMin - 4);
	return EXAMPLE_HOMES.map((home) => ({
		...home,
		rooms: home.rooms + more,
		size: home.size + more * 18,
		rent: share === 1 ? home.rent : Math.floor((home.rent * share) / 50) * 50
	}));
}

const CENTER = { lat: 59, lng: 15 };
const KM_PER_DEGREE = 111.195;
const DAY_MS = 86_400_000;

/** One example scored by the app's own rules (spec 6). */
export function scoreExample(
	home: ExampleHome,
	wishes: Pick<VisitorWishes, 'roomsMin' | 'rentMax'>,
	weights: VisitorWeights = EVEN_WEIGHTS
): ScoredListing {
	// Its age is what counts, so any fixed day gives the same score everywhere.
	const now = new Date('2026-06-15T12:00:00Z');
	const listing: ScoringListing = {
		title: home.address,
		lat: CENTER.lat + home.km / KM_PER_DEGREE,
		lng: CENTER.lng,
		rooms: home.rooms,
		rent_sek: home.rent,
		utilities_sek: null,
		balcony: home.balcony,
		garden: home.garden,
		build_year: null,
		renovation_year: null,
		available_from: null,
		available_to: null,
		contract_type: 'first_hand',
		first_seen_at: new Date(now.getTime() - home.daysOld * DAY_MS).toISOString(),
		condition: home.condition
	};
	return scoreListing(listing, visitorPreferences(wishes, weights), [{ center: CENTER }], now);
}

/** The examples as the feed would show them: the best first. */
export function rankExamples(
	wishes: Pick<VisitorWishes, 'roomsMin' | 'rentMax'>,
	weights: VisitorWeights = EVEN_WEIGHTS
): { home: ExampleHome; result: ScoredListing }[] {
	return examplesFor(wishes)
		.map((home) => ({ home, result: scoreExample(home, wishes, weights) }))
		.sort((a, b) => b.result.score - a.result.score);
}
