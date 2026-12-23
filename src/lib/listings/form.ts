import { formText as text } from '#lib/form.ts';
import type { ContractType, ListingFields, ListingType } from '#lib/supabase/database.types.ts';

/** The fields of the manual listing form (spec 5, manual entry and Facebook paste). */
export const LISTING_FORM_FIELDS = [
	'url',
	'title',
	'address',
	'area',
	'type',
	'rooms',
	'size_m2',
	'rent_sek',
	'utilities_sek',
	'balcony',
	'garden',
	'build_year',
	'renovation_year',
	'available_from',
	'available_to',
	'closes_at',
	'contract_type',
	'furnished',
	'description'
] as const;

export type ListingFormField = (typeof LISTING_FORM_FIELDS)[number];

/** The position's hidden fields: only sent when the member tapped "I'm standing here". */
export const POSITION_FIELDS = ['lat', 'lng'] as const;

/** Why a field was not accepted, so the form can say it next to the field. */
export type ListingFormError =
	| { reason: 'required' }
	| { reason: 'too_long'; max: number }
	| { reason: 'url' }
	| { reason: 'number'; decimals: boolean }
	| { reason: 'range'; min: number; max: number }
	| { reason: 'date' }
	| { reason: 'before_start' }
	| { reason: 'choice' };

export type ListingFormErrors = Partial<Record<ListingFormField, ListingFormError>>;

/** The fields in the order the form shows them, for listing errors in that order. */
export const LISTING_FORM_ORDER: ListingFormField[] = [
	'url',
	'address',
	'area',
	'title',
	'type',
	'contract_type',
	'rent_sek',
	'utilities_sek',
	'rooms',
	'size_m2',
	'build_year',
	'renovation_year',
	'available_from',
	'available_to',
	'closes_at',
	'description'
];

// A unit typed after a figure ("8 500 kr", "8500:-", "9 000 kr/mån", "52 kvm").
const TRAILING_UNIT = /(?::-|kr|sek|kvm|m2|m²)?(?:\/(?:mån(?:ad)?|month))?$/i;

// A web address without https://: a domain name, then perhaps a path.
const BARE_LINK = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i;

/** Whether a let ends before it starts. The dates are YYYY-MM-DD, so they compare as text. */
export function endsBeforeStart(
	from: string | null | undefined,
	to: string | null | undefined
): boolean {
	// One day is a let too.
	return Boolean(from && to && to < from);
}

export type ParsedListingForm =
	| {
			ok: true;
			value: { listing: ListingFields; source: 'manual' | 'facebook'; url: string | null };
	  }
	| { ok: false; errors: ListingFormErrors };

/** A saved home as the form's fields, to correct it. Figures get the language's own decimal sign. */
export function listingFormValues(
	listing: Omit<ListingFields, 'lat' | 'lng'>,
	url: string | null,
	locale: string
): Record<ListingFormField, string> {
	const figure = (value: number | null | undefined) =>
		value == null ? '' : Number(value).toLocaleString(locale, { useGrouping: false });
	const choice = (value: boolean | null | undefined) => (value == null ? '' : value ? 'yes' : 'no');
	return {
		url: url ?? '',
		title: listing.title ?? '',
		address: listing.address ?? '',
		area: listing.area ?? '',
		type: listing.type ?? 'other',
		rooms: figure(listing.rooms),
		size_m2: figure(listing.size_m2),
		rent_sek: figure(listing.rent_sek),
		utilities_sek: figure(listing.utilities_sek),
		balcony: choice(listing.balcony),
		garden: choice(listing.garden),
		build_year: figure(listing.build_year),
		renovation_year: figure(listing.renovation_year),
		available_from: listing.available_from ?? '',
		available_to: listing.available_to ?? '',
		closes_at: listing.closes_at ?? '',
		contract_type: listing.contract_type ?? 'unknown',
		furnished: choice(listing.furnished),
		description: listing.description ?? ''
	};
}

const TYPES: ListingType[] = ['apartment', 'house', 'room', 'other'];
const CONTRACTS: ContractType[] = ['first_hand', 'second_hand', 'unknown'];

/** A listing found on Facebook gets the Facebook source; anything else is manual. */
export function sourceForUrl(url: string | null): 'manual' | 'facebook' {
	if (!url) return 'manual';
	try {
		const host = new URL(url).hostname.toLowerCase();
		return /(^|\.)(facebook\.com|fb\.com|fb\.me)$/.test(host) ? 'facebook' : 'manual';
	} catch {
		return 'manual';
	}
}

/**
 * The listing's position from the form's hidden fields, to about a metre, or
 * null without one. Both have to be real coordinates: half a position is none.
 */
export function parsePosition(form: FormData): { lat: number; lng: number } | null {
	const [lat, lng] = POSITION_FIELDS.map((name) => {
		const raw = text(form, name);
		return /^-?\d+(\.\d+)?$/.test(raw) ? Math.round(Number(raw) * 1e5) / 1e5 : NaN;
	});
	return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/**
 * Reads and checks the manual listing form. Limits match the checks on the
 * listing table. An address or a title is required so the listing can be told
 * apart from others.
 */
export function parseListingForm(form: FormData): ParsedListingForm {
	const errors: ListingFormErrors = {};

	function optionalText(name: ListingFormField, max: number): string | null {
		const value = text(form, name);
		if (value.length > max) errors[name] = { reason: 'too_long', max };
		return value === '' ? null : value;
	}

	function optionalNumber(
		name: ListingFormField,
		min: number,
		max: number,
		decimals = false
	): number | null {
		const raw = text(form, name).replace(/\s/g, '').replace(TRAILING_UNIT, '').replace(',', '.');
		if (raw === '') return null;
		const pattern = decimals ? /^\d+(\.\d+)?$/ : /^\d+$/;
		if (!pattern.test(raw)) {
			errors[name] = { reason: 'number', decimals };
			return null;
		}
		const value = Number(raw);
		if (value < min || value > max) {
			errors[name] = { reason: 'range', min, max };
			return null;
		}
		return decimals ? Math.round(value * 10) / 10 : value;
	}

	function optionalDate(name: ListingFormField): string | null {
		const raw = text(form, name);
		if (raw === '') return null;
		if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
			errors[name] = { reason: 'date' };
			return null;
		}
		return raw;
	}

	/** "yes", "no" or "" (unknown). */
	function optionalBoolean(name: ListingFormField): boolean | null {
		const raw = text(form, name);
		return raw === 'yes' ? true : raw === 'no' ? false : null;
	}

	let url = optionalText('url', 2000);
	// A link copied without its start, such as www.example.com/hem.
	if (url !== null && BARE_LINK.test(url)) url = `https://${url}`;
	if (url !== null && !/^https?:\/\/[^\s]+$/.test(url)) {
		errors.url = { reason: 'url' };
		url = null;
	}

	const title = optionalText('title', 300);
	const address = optionalText('address', 300);
	if (!title && !address && !errors.title && !errors.address) {
		// Either one is enough; both are marked so the member sees the choice.
		errors.address = { reason: 'required' };
		errors.title = { reason: 'required' };
	}

	// Left as unknown: stored as other, as when a fetched listing does not say.
	const type = (text(form, 'type') || 'other') as ListingType;
	if (!TYPES.includes(type)) errors.type = { reason: 'choice' };
	const contract = text(form, 'contract_type') as ContractType;
	if (!CONTRACTS.includes(contract)) errors.contract_type = { reason: 'choice' };

	const listing: ListingFields = {
		title,
		address,
		area: optionalText('area', 200),
		type,
		rooms: optionalNumber('rooms', 0, 50, true),
		size_m2: optionalNumber('size_m2', 0, 10000, true),
		rent_sek: optionalNumber('rent_sek', 0, 1_000_000),
		utilities_sek: optionalNumber('utilities_sek', 0, 100_000),
		balcony: optionalBoolean('balcony'),
		garden: optionalBoolean('garden'),
		build_year: optionalNumber('build_year', 1000, 2200),
		renovation_year: optionalNumber('renovation_year', 1000, 2200),
		available_from: optionalDate('available_from'),
		available_to: optionalDate('available_to'),
		closes_at: optionalDate('closes_at'),
		contract_type: contract,
		furnished: optionalBoolean('furnished'),
		description: optionalText('description', 20000),
		...parsePosition(form)
	};

	if (endsBeforeStart(listing.available_from, listing.available_to)) {
		errors.available_to = { reason: 'before_start' };
	}

	if (Object.keys(errors).length > 0) return { ok: false, errors };
	return { ok: true, value: { listing, source: sourceForUrl(url), url } };
}
