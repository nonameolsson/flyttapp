/** A list of homes shared by link (spec 7.3, issue #226). Pure, so it is tested. */
import { formText } from '#lib/form.ts';
import { formatLongDate, formatWhole } from '#lib/finance/summary.ts';
import { textLanguage } from '#lib/listings/language.ts';
import { externalMapUrl } from '#lib/map/pins.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	HomePart,
	Language,
	SharedShortlistHome,
	SharedShortlistPayload,
	SharedWholeHome
} from '#lib/supabase/database.types.ts';

export const SHORTLIST_DAYS = { default: 14, min: 1, max: 90 } as const;
/** How long the link to one home's page works after it was last shared. */
export const HOME_LINK_DAYS = 30;
export const SHORTLIST_LIMITS = { name: 100, greeting: 1000 } as const;

export type ShortlistValues = { name: string; greeting: string; days: string; language: Language };
export type ShortlistProblem = 'name' | 'greeting' | 'days';

// Count characters as the database does, not UTF-16 units.
const length = (text: string) => [...text].length;

// A browser sends a line break as two characters, but counts it as one.
const greetingText = (form: FormData) => formText(form, 'greeting').replace(/\r\n/g, '\n').trim();

/** The greeting alone, or null when it is too long. */
export function parseGreeting(form: FormData): string | null {
	const greeting = greetingText(form);
	return length(greeting) > SHORTLIST_LIMITS.greeting ? null : greeting;
}

/** What of the ad one home's page can show, in the page's order. */
export const HOME_PARTS: readonly HomePart[] = ['photos', 'facts', 'description', 'ad'];
/** The most photos and notes of the household's own on one page, as in the database. */
const PICKED_MAX = { photo: 40, note: 200 } as const;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What a member has chosen that one home's page shows. */
export function parseHomePage(form: FormData) {
	const chosen = form.getAll('part');
	const picked = (name: 'photo' | 'note') =>
		[...new Set(form.getAll(name).map(String))]
			.filter((id) => UUID.test(id))
			.slice(0, PICKED_MAX[name]);
	return {
		parts: HOME_PARTS.filter((part) => chosen.includes(part)),
		photo_ids: picked('photo'),
		note_ids: picked('note')
	};
}

/**
 * How many of the household's own photos and notes a link shows: one that has
 * been removed since it was picked is not on the page. Null when there are none.
 */
export function ownOnPage(
	link: { photo_ids: string[]; note_ids: string[] },
	photos: { id: string }[],
	notes: { id: string }[]
): { photos: number; notes: number } | null {
	const own = {
		photos: photos.filter(({ id }) => link.photo_ids.includes(id)).length,
		notes: notes.filter(({ id }) => link.note_ids.includes(id)).length
	};
	return own.photos + own.notes > 0 ? own : null;
}

export function parseShortlistForm(
	form: FormData
):
	| { ok: true; values: ShortlistValues; days: number }
	| { ok: false; values: ShortlistValues; problem: ShortlistProblem } {
	const values: ShortlistValues = {
		name: formText(form, 'name').trim(),
		greeting: greetingText(form),
		days: formText(form, 'days').trim(),
		language: formText(form, 'language') === 'en' ? 'en' : 'sv'
	};
	const fail = (problem: ShortlistProblem) => ({ ok: false as const, values, problem });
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

/** Fetchers that only draw a link's preview: not someone opening the list. */
export function isLinkPreview(userAgent: string): boolean {
	return /bot\b|crawl|spider|preview|facebookexternalhit|whatsapp|slack|discord|telegram|embedly/i.test(
		userAgent
	);
}

/**
 * A picked home as the shared page will get it, for the sender's preview.
 * Repeats what shared_shortlist() chooses: change both together.
 */
export function previewHome(listing: {
	address: string | null;
	area: string | null;
	type: SharedShortlistHome['type'];
	rooms: number | null;
	size_m2: number | null;
	rent_sek: number | null;
	available_from: string | null;
	removed_at: string | null;
	listing_image: { url: string; position: number }[];
	listing_source: { source: string; url: string | null; removed_at: string | null }[];
}): SharedShortlistHome {
	const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	const image = [...listing.listing_image].sort(
		(a, b) => a.position - b.position || by(a.url, b.url)
	)[0];
	const ad = listing.listing_source
		.filter((source) => !source.removed_at && /^https?:\/\//i.test(source.url ?? ''))
		.sort(
			(a, b) =>
				Number(a.source === 'facebook') - Number(b.source === 'facebook') ||
				by(a.source, b.source) ||
				by(a.url ?? '', b.url ?? '')
		)[0];
	return {
		address: listing.address,
		area: listing.area,
		type: listing.type,
		rooms: listing.rooms,
		size_m2: listing.size_m2,
		rent_sek: listing.rent_sek,
		available_from: listing.available_from,
		gone: listing.removed_at !== null,
		image: image?.url ?? null,
		url: listing.removed_at === null ? (ad?.url ?? null) : null
	};
}

/** What the link to one home's page is called: never its title, which can be pasted text. */
export function homeLinkName(
	home: { address: string | null; type: SharedShortlistHome['type'] },
	locale: Language
): string {
	const name = home.address?.trim() || TYPES[home.type]({}, { locale });
	return [...name].slice(0, SHORTLIST_LIMITS.name).join('');
}

/** The rest of the ad, for the page of one home. A fact nobody has stated is left out. */
function wholeHome(home: SharedShortlistHome, whole: SharedWholeHome, locale: Language, now: Date) {
	const options = { locale };
	const date = (day: string | null) => day && formatLongDate(day, locale);
	const yesNo = (value: boolean | null) =>
		value === null ? null : value ? m.listing_yes({}, options) : m.listing_no({}, options);
	const contract = {
		first_hand: m.listing_contract_first_hand({}, options),
		second_hand: m.listing_contract_second_hand({}, options),
		unknown: null
	}[whole.contract_type];
	// A day that has passed helps no one. Days are "2027-01-10", as is today in Sweden.
	const today = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
	const facts: { label: string; value: string | null }[] = [
		{ label: m.listing_field_contract({}, options), value: contract },
		{ label: m.listing_field_available_from({}, options), value: date(home.available_from) },
		{ label: m.shared_home_until({}, options), value: date(whole.available_to) },
		{
			label: m.listing_field_closes_at({}, options),
			// Nor does the last day to apply for a home that is gone.
			value:
				!home.gone && whole.closes_at && whole.closes_at >= today ? date(whole.closes_at) : null
		},
		{
			label: m.listing_field_utilities({}, options),
			value:
				whole.utilities_sek === null
					? null
					: m.listing_rent_per_month({ rent: formatWhole(whole.utilities_sek, locale) }, options)
		},
		{ label: m.listing_field_furnished({}, options), value: yesNo(whole.furnished) },
		{ label: m.listing_field_balcony({}, options), value: yesNo(whole.balcony) },
		{ label: m.listing_field_garden({}, options), value: yesNo(whole.garden) },
		{ label: m.listing_field_build_year({}, options), value: whole.build_year?.toString() ?? null },
		{
			label: m.listing_field_renovation_year({}, options),
			value: whole.renovation_year?.toString() ?? null
		}
	];
	const descriptionLang = textLanguage(whole.description ?? '', locale);
	return {
		// Nothing stops an ad from listing a photo twice.
		images: [...new Set(whole.images)],
		ownPhotos: whole.own_photos,
		ownPhotosTitle: m.shared_home_own_photos({}, options),
		notes: whole.notes.map((text) => ({ text, lang: textLanguage(text, locale) })),
		notesTitle: m.shared_home_notes({}, options),
		/** Whether the link is to lead to the ad: one that is not there is then said to be missing. */
		showsAd: whole.parts.includes('ad'),
		description: whole.description,
		descriptionLang,
		/** Said when the ad is not written in the page's language. */
		descriptionNote:
			!whole.description || descriptionLang === locale
				? null
				: descriptionLang === 'sv'
					? m.shared_home_text_sv({}, options)
					: m.shared_home_text_en({}, options),
		facts: facts.flatMap(({ label, value }) => (value === null ? [] : [{ label, value }])),
		map: externalMapUrl({
			address: home.address,
			area: home.area,
			lat: null,
			lng: null,
			position_looked_up: false
		}),
		factsTitle: m.listing_facts_title({}, options),
		photosTitle: m.shared_home_photos({}, options),
		descriptionTitle: m.listing_description_title({}, options),
		mapLabel: m.shared_home_map({}, options)
	};
}

/** One home on the shared page, in the list's language. */
export function shortlistHome(home: SharedShortlistHome, locale: Language, now = new Date()) {
	const options = { locale };
	const type = TYPES[home.type]({}, options);
	const number = (value: number) =>
		value.toLocaleString(locale === 'sv' ? 'sv-SE' : 'en-GB', { maximumFractionDigits: 1 });
	// A pasted home's title can be the pasted text, so a home without an address
	// is named by its type.
	const name = home.address ?? type;
	const rent = home.rent_sek === null ? null : formatWhole(home.rent_sek, locale);
	const rooms = home.rooms === null ? null : number(home.rooms);
	const size = home.size_m2 === null ? null : number(home.size_m2);
	const missing = m.listing_missing({}, options);
	const roomsText = rooms === null ? null : m.listing_rooms({ rooms }, options);
	const sizeText = size === null ? null : m.listing_size({ size }, options);
	const available =
		home.available_from === null
			? null
			: m.listing_available_from({ date: formatLongDate(home.available_from, locale) }, options);
	return {
		name,
		place:
			[home.address ? type : null, home.area]
				.filter((part) => part && !name.toLowerCase().includes(part.toLowerCase()))
				.join(', ') || null,
		rent: rent === null ? null : m.listing_rent_per_month({ rent }, options),
		/** The key tag's three boxes: rent, rooms and size. */
		boxes: [
			{
				label: m.listing_box_rent({}, options),
				value: rent === null ? null : m.summary_amount({ amount: rent }, options)
			},
			{ label: m.listing_field_rooms({}, options), value: rooms },
			{ label: m.listing_box_size({}, options), value: size }
		].map((box) => ({ ...box, value: box.value ?? missing, missing: box.value === null })),
		available,
		rooms: roomsText,
		size: sizeText,
		facts: [roomsText, sizeText, available].filter((fact) => fact !== null),
		gone: home.gone,
		image: home.image,
		url: home.url,
		whole: home.whole ? wholeHome(home, home.whole, locale, now) : null
	};
}

export function buildShortlist(data: SharedShortlistPayload) {
	const locale = data.language;
	const homes = data.homes.map((home) => shortlistHome(home, locale));
	const only = homes.length === 1 && homes[0].whole ? homes[0] : null;
	return {
		locale,
		name: data.name,
		greeting: data.greeting,
		homes,
		validUntil: m.shared_valid_until({ date: formatLongDate(data.expires_at, locale) }, { locale }),
		lead: only
			? only.gone
				? m.shared_home_gone({}, { locale })
				: m.shared_home_lead({}, { locale })
			: data.homes.length === 1
				? m.shortlist_lead_one({}, { locale })
				: m.shortlist_lead({ count: data.homes.length }, { locale }),
		/** For a chat's preview of the link: one home's own page says what the home is. */
		summary: only
			? [
					only.gone ? m.shortlist_home_gone({}, { locale }) : null,
					only.place,
					only.rooms,
					only.size,
					only.rent
				]
					.filter(Boolean)
					.join(' · ')
			: data.homes.length === 1
				? m.shortlist_count_one({}, { locale })
				: m.shortlist_count({ count: data.homes.length }, { locale }),
		/** One home's page ends with it. */
		reply: m.shared_home_reply({}, { locale }),
		noAd: m.shortlist_no_ad({}, { locale }),
		counted: m.shortlist_counted({}, { locale }),
		empty: m.shortlist_empty({}, { locale }),
		goneLabel: m.shortlist_home_gone({}, { locale }),
		adLabel: m.shortlist_ad({}, { locale }),
		sharedBy: m.shared_by({}, { locale })
	};
}
