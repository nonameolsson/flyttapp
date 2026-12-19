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
export type ListingFormErrors = Partial<Record<ListingFormField, true>>;

export type ParsedListingForm =
	| {
			ok: true;
			value: { listing: ListingFields; source: 'manual' | 'facebook'; url: string | null };
	  }
	| { ok: false; errors: ListingFormErrors };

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
 * Reads and checks the manual listing form. Limits match the checks on the
 * listing table. An address or a title is required so the listing can be told
 * apart from others.
 */
export function parseListingForm(form: FormData): ParsedListingForm {
	const errors: ListingFormErrors = {};

	function optionalText(name: ListingFormField, max: number): string | null {
		const value = text(form, name);
		if (value.length > max) errors[name] = true;
		return value === '' ? null : value;
	}

	function optionalNumber(
		name: ListingFormField,
		min: number,
		max: number,
		decimals = false
	): number | null {
		const raw = text(form, name).replace(/\s/g, '').replace(',', '.');
		if (raw === '') return null;
		const pattern = decimals ? /^\d+(\.\d+)?$/ : /^\d+$/;
		const value = Number(raw);
		if (!pattern.test(raw) || value < min || value > max) {
			errors[name] = true;
			return null;
		}
		return decimals ? Math.round(value * 10) / 10 : value;
	}

	function optionalDate(name: ListingFormField): string | null {
		const raw = text(form, name);
		if (raw === '') return null;
		if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
			errors[name] = true;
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
	if (url !== null && !/^https?:\/\/[^\s]+$/.test(url)) {
		errors.url = true;
		url = null;
	}

	const title = optionalText('title', 300);
	const address = optionalText('address', 300);
	if (!title && !address) errors.address = true;

	const type = text(form, 'type') as ListingType;
	if (!TYPES.includes(type)) errors.type = true;
	const contract = text(form, 'contract_type') as ContractType;
	if (!CONTRACTS.includes(contract)) errors.contract_type = true;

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
		description: optionalText('description', 20000)
	};

	if (Object.keys(errors).length > 0) return { ok: false, errors };
	return { ok: true, value: { listing, source: sourceForUrl(url), url } };
}
