import { getLocale } from '#lib/paraglide/runtime.js';
import { m } from '#lib/paraglide/messages.js';
import type { ListingFormError, ListingFormField } from './form.ts';

function figure(n: number, grouped: boolean): string {
	return n.toLocaleString(getLocale(), { useGrouping: grouped });
}

/** What to do about a field the manual listing form did not accept. */
export function listingErrorText(error: ListingFormError): string {
	switch (error.reason) {
		case 'required':
			return m.listing_error_required();
		case 'too_long':
			return m.listing_error_too_long({ max: figure(error.max, true) });
		case 'url':
			return m.listing_error_url();
		case 'number':
			return error.decimals ? m.listing_error_decimal() : m.listing_error_number();
		case 'range': {
			// Years read best without a thousands space; amounts with one.
			const grouped = error.max >= 10000;
			return m.listing_error_range({
				min: figure(error.min, grouped),
				max: figure(error.max, grouped)
			});
		}
		case 'date':
			return m.listing_error_date();
		case 'before_start':
			return m.listing_error_before_start();
		case 'choice':
			return m.listing_error_choice();
	}
}

/** Each field's label as the form shows it, for the list of fields to fix. */
export function listingFieldLabel(field: ListingFormField): string {
	const labels: Partial<Record<ListingFormField, () => string>> = {
		url: m.new_listing_url,
		address: m.new_listing_address,
		area: m.new_listing_area,
		title: m.new_listing_heading,
		type: m.listing_field_type,
		contract_type: m.listing_field_contract,
		rent_sek: m.new_listing_rent,
		utilities_sek: m.new_listing_utilities,
		rooms: m.listing_field_rooms,
		size_m2: m.new_listing_size,
		build_year: m.listing_field_build_year,
		renovation_year: m.listing_field_renovation_year,
		available_from: m.listing_field_available_from,
		available_to: m.new_listing_available_to,
		closes_at: m.listing_field_closes_at,
		description: m.listing_description_title
	};
	return labels[field]?.() ?? field;
}
