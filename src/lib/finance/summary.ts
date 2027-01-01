import { formatPhone } from '#lib/contact.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	ApplicationItem,
	SummaryField,
	EmploymentType,
	Language,
	SavingsBand,
	SummaryMember,
	SummaryPayload
} from '#lib/supabase/database.types.ts';

/**
 * The landlord summary (spec 7.5) as display text in one language. The page,
 * the share link and the PDF all render this, so they always say the same.
 * The payload already holds only the fields the household chose.
 */

export type SummaryRow = { label: string; value: string; figure?: boolean };

/** A picture as an address of its own (`data:`), so it goes wherever the summary does. */
export type SummaryPhoto = { src: string; alt: string };

export type SummaryMemberDoc = { name: string; photo: SummaryPhoto | null; rows: SummaryRow[] };

export type SummaryDoc = {
	locale: Language;
	title: string;
	household: string | null;
	/** "Intresseanmälan för Storgatan 1", when made for a listing. */
	subtitle: string | null;
	introHeading: string;
	intro: string | null;
	/** Ticket boxes: combined income, rent, rent share, savings. */
	facts: SummaryRow[];
	/** "Income is 3.6 times the rent." */
	ratioNote: string | null;
	/** One photo of both members, in place of one each; the caption is their names. */
	photo: (SummaryPhoto & { caption: string | null }) | null;
	members: SummaryMemberDoc[];
	/** "Sent separately": the documents marked ready, names and dates only. */
	documents: { heading: string; lede: string; lines: string[] } | null;
	footer: string;
	/** True when nothing was chosen or nothing is filled in. */
	empty: boolean;
};

type Options = {
	locale: Language;
	/** The listing's address (or title) when the summary is made for one listing. */
	listing?: string | null;
	/** That listing's start date (YYYY-MM-DD): the move-in date is never before it. */
	availableFrom?: string | null;
};

export function applicationItemLabel(item: ApplicationItem, locale: Language): string {
	const o = { locale };
	switch (item) {
		case 'id':
			return m.application_item_id({}, o);
		case 'employment_certificate':
			return m.application_item_employment_certificate({}, o);
		case 'income_proof':
			return m.application_item_income_proof({}, o);
		case 'credit_check':
			return m.application_item_credit_check({}, o);
		// The housing reference, which a letter from the landlord is part of.
		default:
			return m.application_item_references({}, o);
	}
}

/** A member's stored photo as the address of a picture. */
export function photoSrc(base64: string): string {
	return `data:image/jpeg;base64,${base64}`;
}

/** "Alex och Sam", the names of those in one photo. */
export function joinNames(names: string[], locale: Language): string {
	return new Intl.ListFormat(intlLocale(locale)).format(names);
}

/** A summary field group's name, as the summary page and the message composer offer it. */
export function summaryFieldLabel(field: SummaryField): string {
	switch (field) {
		case 'photo':
			return m.summary_field_photo();
		case 'contact':
			return m.summary_field_contact();
		case 'household_size':
			return m.summary_field_household_size();
		case 'move_in':
			return m.summary_field_move_in();
		case 'names':
			return m.summary_field_names();
		case 'intro':
			return m.summary_field_intro();
		case 'employment':
			return m.summary_field_employment();
		case 'income':
			return m.summary_field_income();
		case 'ratio':
			return m.summary_field_ratio();
		case 'housing':
			return m.summary_field_housing();
		case 'guarantor':
			return m.summary_field_guarantor();
		case 'references':
			return m.summary_field_references();
		case 'pets_smoking':
			return m.summary_field_pets_smoking();
		case 'savings':
			return m.summary_field_savings();
		case 'savings_range':
			return m.summary_field_savings_range();
		default:
			return m.summary_field_documents();
	}
}

export function employmentLabel(type: EmploymentType, locale: Language): string {
	const o = { locale };
	switch (type) {
		case 'permanent':
			return m.employment_permanent({}, o);
		case 'probationary':
			return m.employment_probationary({}, o);
		case 'fixed_term':
			return m.employment_fixed_term({}, o);
		case 'hourly':
			return m.employment_hourly({}, o);
		case 'self_employed':
			return m.employment_self_employed({}, o);
		case 'student':
			return m.employment_student({}, o);
		case 'retired':
			return m.employment_retired({}, o);
		default:
			return m.employment_other({}, o);
	}
}

function intlLocale(locale: Language): string {
	return locale === 'sv' ? 'sv-SE' : 'en-GB';
}

/** Whole numbers with the language's thousands separator. */
export function formatWhole(value: number, locale: Language): string {
	return Math.round(value).toLocaleString(intlLocale(locale));
}

export function formatSek(value: number, locale: Language): string {
	return m.summary_amount({ amount: formatWhole(value, locale) }, { locale });
}

export function formatSekMonth(value: number, locale: Language): string {
	return m.listing_rent_per_month({ rent: formatWhole(value, locale) }, { locale });
}

export function formatBand([low, high]: SavingsBand, locale: Language): string {
	if (high === null) return m.summary_band_open({ low: formatWhole(low, locale) }, { locale });
	return m.summary_band(
		{ low: formatWhole(low, locale), high: formatWhole(high, locale) },
		{ locale }
	);
}

/** "28 %" in Swedish, "28%" in English. */
export function formatPercent(share: number, locale: Language): string {
	const value = Math.round(share * 100);
	return locale === 'sv' ? `${value}\u00a0%` : `${value}%`;
}

/** "mars 2021" or "March 2021". */
export function formatMonth(isoDate: string, locale: Language): string {
	return new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).toLocaleDateString(intlLocale(locale), {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

/** "26 december 2026" or "26 December 2026". */
export function formatLongDate(
	iso: string,
	locale: Language,
	timeZone = 'Europe/Stockholm'
): string {
	return new Date(iso).toLocaleDateString(intlLocale(locale), {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone
	});
}

function memberRows(member: SummaryMember, locale: Language): SummaryRow[] {
	const o = { locale };
	const rows: SummaryRow[] = [];
	if (member.phone) {
		rows.push({ label: m.summary_row_phone({}, o), value: formatPhone(member.phone) });
	}
	if (member.email) rows.push({ label: m.summary_row_email({}, o), value: member.email });
	if (member.employer) rows.push({ label: m.summary_row_employer({}, o), value: member.employer });
	if (member.position) rows.push({ label: m.summary_row_position({}, o), value: member.position });
	if (member.employment_type) {
		rows.push({
			label: m.summary_row_employment({}, o),
			value: employmentLabel(member.employment_type, locale)
		});
	}
	if (member.employment_start) {
		rows.push({
			label:
				member.employment_type === 'self_employed'
					? m.summary_row_business_since({}, o)
					: m.summary_row_since({}, o),
			value: formatMonth(member.employment_start, locale)
		});
	}
	if (member.monthly_income !== undefined) {
		rows.push({
			label: m.summary_row_income({}, o),
			value: formatSekMonth(member.monthly_income, locale),
			figure: true
		});
	}
	if (member.savings !== undefined) {
		rows.push({
			label: m.summary_row_savings({}, o),
			value: formatSek(member.savings, locale),
			figure: true
		});
	}
	if (member.savings_band) {
		rows.push({
			label: m.summary_row_savings({}, o),
			value: formatBand(member.savings_band, locale),
			figure: true
		});
	}
	// Left out when the reference already says it.
	if (member.current_housing && !member.reference_info?.includes(member.current_housing)) {
		rows.push({ label: m.summary_row_housing({}, o), value: member.current_housing });
	}
	if (member.reference_info) {
		rows.push({ label: m.summary_row_references({}, o), value: member.reference_info });
	}
	if (member.pets) rows.push({ label: m.summary_row_pets({}, o), value: member.pets });
	if (member.smoking !== undefined) {
		rows.push({
			label: m.summary_row_smoking({}, o),
			value: member.smoking ? m.summary_smoking_yes({}, o) : m.summary_smoking_no({}, o)
		});
	}
	return rows;
}

/** "2 vuxna, 1 barn"; children are left out when there are none. */
function householdSize(adults: number, children: number, locale: Language): string {
	const o = { locale };
	const grown = adults === 1 ? m.summary_adults_one({}, o) : m.summary_adults({ count: adults }, o);
	if (children === 0) return grown;
	const young =
		children === 1 ? m.summary_children_one({}, o) : m.summary_children({ count: children }, o);
	return `${grown}, ${young}`;
}

/** "Anställningsintyg (Alex), daterat 2 november 2026", one line per ready document. */
function documentLines(payload: SummaryPayload, locale: Language): string[] {
	const o = { locale };
	return payload.members.flatMap((member, i) => {
		const name = member.name ?? m.summary_member_fallback({ n: i + 1 }, o);
		// ID is shown when the contract is signed, not sent, and having looked up
		// one's own credit record is nothing to send a landlord.
		const sent = (member.documents ?? []).filter(
			(entry) => entry.item !== 'id' && entry.item !== 'credit_check'
		);
		return sent.map((entry) => {
			const item = applicationItemLabel(entry.item, locale);
			return entry.ready_on
				? m.summary_document_dated(
						{ item, name, date: formatLongDate(`${entry.ready_on}T12:00:00Z`, locale) },
						o
					)
				: m.summary_document({ item, name }, o);
		});
	});
}

export function buildSummary(
	payload: SummaryPayload,
	{ locale, listing = null, availableFrom = null }: Options
): SummaryDoc {
	const o = { locale };
	const facts: SummaryRow[] = [];

	if (payload.adults !== undefined) {
		facts.push({
			label: m.summary_fact_household({}, o),
			value: householdSize(payload.adults, payload.children ?? 0, locale)
		});
	}
	if (payload.fields.includes('move_in')) {
		// As {move_in} in the messages (7.6): the later of the two, when the home
		// is free and the household can move.
		const moveIn = [payload.move_in, availableFrom]
			.filter((d) => d != null)
			.sort()
			.at(-1);
		if (moveIn) {
			facts.push({
				label: m.summary_fact_move_in({}, o),
				value: formatLongDate(`${moveIn}T12:00:00Z`, locale)
			});
		}
	}

	if (payload.combined_income !== undefined) {
		facts.push({
			label: m.summary_fact_income({}, o),
			value: formatSekMonth(payload.combined_income, locale),
			figure: true
		});
	}
	if (payload.rent_sek !== undefined) {
		facts.push({
			label: m.summary_fact_rent({}, o),
			value: formatSekMonth(payload.rent_sek, locale),
			figure: true
		});
	}
	if (payload.rent_to_income !== undefined) {
		facts.push({
			label: m.summary_fact_rent_share({}, o),
			value: formatPercent(payload.rent_to_income, locale),
			figure: true
		});
	}
	if (payload.combined_savings !== undefined) {
		facts.push({
			label: m.summary_fact_savings({}, o),
			value: formatSek(payload.combined_savings, locale),
			figure: true
		});
	}
	if (payload.combined_savings_band) {
		facts.push({
			label: m.summary_fact_savings({}, o),
			value: formatBand(payload.combined_savings_band, locale),
			figure: true
		});
	}

	if (payload.guarantor) {
		facts.push({
			label: m.summary_field_guarantor({}, o),
			value: m.summary_guarantor_yes({}, o)
		});
	}

	const ratioNote =
		payload.rent_to_income && payload.rent_to_income > 0
			? m.summary_ratio_note(
					{
						times: (1 / payload.rent_to_income).toLocaleString(intlLocale(locale), {
							maximumFractionDigits: 1
						})
					},
					o
				)
			: null;

	const members = payload.members
		.map((member, i) => {
			const name = member.name ?? m.summary_member_fallback({ n: i + 1 }, o);
			return {
				named: Boolean(member.name),
				name,
				photo: member.photo
					? { src: photoSrc(member.photo), alt: m.summary_photo_alt({ name }, o) }
					: null,
				rows: memberRows(member, locale)
			};
		})
		.filter((member) => member.named || member.photo || member.rows.length > 0)
		.map(({ name, photo, rows }) => ({ name, photo, rows }));

	const names = payload.members.flatMap((member) => member.name ?? []);
	// Named only when everyone in it can be.
	const caption =
		names.length > 0 && names.length === payload.members.length ? joinNames(names, locale) : null;
	const photo = payload.photo
		? {
				src: photoSrc(payload.photo),
				alt: caption ? m.summary_photo_alt({ name: caption }, o) : m.summary_photo_alt_both({}, o),
				caption
			}
		: null;

	const intro = payload.introduction ?? null;
	const lines = documentLines(payload, locale);
	const documents =
		lines.length > 0
			? {
					heading: m.summary_documents_heading({}, o),
					lede: m.summary_documents_lede({}, o),
					lines
				}
			: null;

	return {
		locale,
		title: m.summary_title({}, o),
		household: payload.household ?? null,
		subtitle: listing ? m.summary_subtitle_listing({ address: listing }, o) : null,
		introHeading: m.summary_intro_heading({}, o),
		intro,
		facts,
		ratioNote,
		photo,
		members,
		documents,
		footer: m.summary_footer({}, o),
		empty:
			facts.length === 0 &&
			members.length === 0 &&
			photo === null &&
			intro === null &&
			documents === null
	};
}
