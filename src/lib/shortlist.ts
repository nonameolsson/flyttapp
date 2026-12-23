/** A list of homes shared by link (spec 7.3, issue #226). Pure, so it is tested. */
import { formText } from '#lib/form.ts';
import { formatLongDate, formatWhole } from '#lib/finance/summary.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	Language,
	SharedShortlistHome,
	SharedShortlistPayload
} from '#lib/supabase/database.types.ts';

export const SHORTLIST_DAYS = { default: 14, min: 1, max: 90 } as const;
export const SHORTLIST_LIMITS = { name: 100, greeting: 1000 } as const;

export type ShortlistValues = { name: string; greeting: string; days: string; language: Language };
export type ShortlistProblem = 'name' | 'greeting' | 'days';

export function parseShortlistForm(
	form: FormData
):
	| { ok: true; values: ShortlistValues; days: number }
	| { ok: false; values: ShortlistValues; problem: ShortlistProblem } {
	const values: ShortlistValues = {
		name: formText(form, 'name').trim(),
		// A browser sends a line break as two characters, but counts it as one.
		greeting: formText(form, 'greeting').replace(/\r\n/g, '\n').trim(),
		days: formText(form, 'days').trim(),
		language: formText(form, 'language') === 'en' ? 'en' : 'sv'
	};
	const fail = (problem: ShortlistProblem) => ({ ok: false as const, values, problem });
	// Count characters as the database does, not UTF-16 units.
	const length = (text: string) => [...text].length;
	if (!values.name || length(values.name) > SHORTLIST_LIMITS.name) return fail('name');
	if (length(values.greeting) > SHORTLIST_LIMITS.greeting) return fail('greeting');
	const days = /^\d{1,3}$/.test(values.days) ? Number(values.days) : 0;
	if (days < SHORTLIST_DAYS.min || days > SHORTLIST_DAYS.max) return fail('days');
	return { ok: true, values, days };
}

const TYPES = {
	apartment: m.listing_type_apartment,
	house: m.listing_type_house,
	room: m.listing_type_room,
	other: m.listing_type_other
};

/** One home on the shared page, in the list's language. */
export function shortlistHome(home: SharedShortlistHome, locale: Language) {
	const options = { locale };
	const type = TYPES[home.type]({}, options);
	const number = (value: number) =>
		value.toLocaleString(locale === 'sv' ? 'sv-SE' : 'en-GB', { maximumFractionDigits: 1 });
	// A pasted home's title can be the pasted text, so a home without an address
	// is named by its type.
	const name = home.address ?? type;
	return {
		name,
		place:
			[home.address ? type : null, home.area]
				.filter((part) => part && !name.toLowerCase().includes(part.toLowerCase()))
				.join(', ') || null,
		rent:
			home.rent_sek === null
				? null
				: m.listing_rent_per_month({ rent: formatWhole(home.rent_sek, locale) }, options),
		facts: [
			home.rooms === null ? null : m.listing_rooms({ rooms: number(home.rooms) }, options),
			home.size_m2 === null ? null : m.listing_size({ size: number(home.size_m2) }, options),
			home.available_from === null
				? null
				: m.listing_available_from({ date: formatLongDate(home.available_from, locale) }, options)
		].filter((fact) => fact !== null),
		gone: home.gone,
		image: home.image,
		url: home.url
	};
}

export function buildShortlist(data: SharedShortlistPayload) {
	const locale = data.language;
	return {
		locale,
		name: data.name,
		greeting: data.greeting,
		homes: data.homes.map((home) => shortlistHome(home, locale)),
		validUntil: m.shared_valid_until({ date: formatLongDate(data.expires_at, locale) }, { locale }),
		empty: m.shortlist_empty({}, { locale }),
		goneLabel: m.shortlist_home_gone({}, { locale }),
		adLabel: m.shortlist_ad({}, { locale }),
		sharedBy: m.shared_by({}, { locale })
	};
}
