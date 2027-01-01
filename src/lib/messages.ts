import { hasPersonnummer } from '#lib/finance/finance.ts';
import { formText } from '#lib/form.ts';
import { isAgency, isLandlordSource } from '#lib/landlords.ts';
import { sourceText } from '#lib/listings/labels.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	Language,
	ListingSourceName,
	ListingStatusName,
	ListingType
} from '#lib/supabase/database.types.ts';

/**
 * Application messages to landlords (spec 7.6): templates with placeholders
 * that are filled in from the listing, the household and a share link. Pure,
 * so the listing page fills them in the browser as the member picks a
 * template, a language or a link. The message's language is chosen per
 * listing and need not be the language of the app.
 */

export const PLACEHOLDERS = [
	'address',
	'rent',
	'landlord',
	'move_in',
	'our_names',
	'summary_link'
] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

export const TEMPLATE_LIMITS = { name: 60, body: 3000 } as const;
/** Room for the note's first line within the 5,000 characters a note may hold. */
export const MESSAGE_MAX = 4800;

export type MessageTemplate = {
	id: string;
	name: string;
	body_sv: string | null;
	body_en: string | null;
};

/** The id of the built-in template, used until the household writes its own. */
export const DEFAULT_TEMPLATE_ID = 'default';

/**
 * Text in the message's own language, which is chosen per listing and need
 * not be the language of the app (so it is not in the Paraglide messages).
 */
const MESSAGE_TEXT: Record<
	Language,
	{
		body: string;
		subject: (address: string) => string;
		theHome: string;
		rent: (sek: string) => string;
		questions: string;
		/** After a viewing, to say that they want the home. */
		goOn: string;
		/** Some time after the application, to ask how it goes. */
		followUp: string;
	}
> = {
	sv: {
		body: [
			'Hej!',
			'',
			'Vi är intresserade av bostaden på {address} och skulle gärna komma på visning.',
			'',
			'Hyran på {rent} i månaden passar oss bra.',
			'Vi kan flytta in från {move_in}.',
			'',
			'Här är vårt underlag, om hushållet och ekonomin: {summary_link}',
			'',
			'Vänliga hälsningar',
			'{our_names}'
		].join('\n'),
		subject: (address) => `Intresseanmälan: ${address}`,
		theHome: 'bostaden',
		rent: (sek) => `${sek} kr`,
		questions: 'Frågor om bostaden:',
		goOn: [
			'Hej!',
			'',
			'Tack för visningen av bostaden på {address}.',
			'',
			'Vi vill gärna hyra den. Vad behöver ni från oss för att gå vidare?',
			'',
			'Vänliga hälsningar',
			'{our_names}'
		].join('\n'),
		followUp: [
			'Hej!',
			'',
			'Vi har sökt bostaden på {address} och är fortfarande intresserade.',
			'',
			'Vet ni när ni kan ge besked? Hör gärna av er om ni behöver något mer från oss.',
			'',
			'Vänliga hälsningar',
			'{our_names}'
		].join('\n')
	},
	en: {
		body: [
			'Hello,',
			'',
			'We are interested in the home at {address} and would love to come to a viewing.',
			'',
			'The rent of {rent} a month suits us well.',
			'We can move in from {move_in}.',
			'',
			'Here is a summary of our household and finances: {summary_link}',
			'',
			'Kind regards,',
			'{our_names}'
		].join('\n'),
		subject: (address) => `Rental application: ${address}`,
		theHome: 'the home',
		rent: (sek) => `SEK ${sek}`,
		questions: 'Questions about the home:',
		goOn: [
			'Hello,',
			'',
			'Thank you for showing us the home at {address}.',
			'',
			'We would like to rent it. What do you need from us to go on?',
			'',
			'Kind regards,',
			'{our_names}'
		].join('\n'),
		followUp: [
			'Hello,',
			'',
			'We have applied for the home at {address} and are still interested.',
			'',
			'Do you know when you can let us know? Please tell us if you need anything more from us.',
			'',
			'Kind regards,',
			'{our_names}'
		].join('\n')
	}
};

/** The built-in template, so a message works before the household writes one. */
export function defaultTemplate(): MessageTemplate {
	return {
		id: DEFAULT_TEMPLATE_ID,
		name: m.message_default_name(),
		body_sv: MESSAGE_TEXT.sv.body,
		body_en: MESSAGE_TEXT.en.body
	};
}

const SHORT_LETTERS = ['goOn', 'followUp'] as const;
/** Which of the app's own short letters. */
export type ShortLetter = (typeof SHORT_LETTERS)[number];

/** The app's own short letters: that they want the home after a viewing, or how the application goes. */
export function shortLetter(kind: ShortLetter, language: Language): string {
	return MESSAGE_TEXT[language][kind];
}

/** The template's text in the language, or in the other language when it has only one. */
export function templateBody(
	template: MessageTemplate,
	language: Language
): { body: string; language: Language } {
	const sv = template.body_sv?.trim() ? template.body_sv : null;
	const en = template.body_en?.trim() ? template.body_en : null;
	if (language === 'en')
		return en ? { body: en, language: 'en' } : { body: sv ?? '', language: 'sv' };
	return sv ? { body: sv, language: 'sv' } : { body: en ?? '', language: 'en' };
}

const intlLocale = (language: Language) => (language === 'sv' ? 'sv-SE' : 'en-GB');

/** The facts a message can be filled in from. */
export type MessageContext = {
	listing: {
		address: string | null;
		title: string | null;
		area: string | null;
		type: ListingType;
		rent_sek: number | null;
		available_from: string | null;
		sources: { source: ListingSourceName }[];
	};
	/** The household members' names, in the order they joined; blank names are skipped. */
	names: (string | null)[];
	/** The member's target move-in date (YYYY-MM-DD), if set. */
	targetMoveIn: string | null;
	/** A share link to the landlord summary (spec 7.5), if one is chosen. */
	summaryLink: string | null;
};

function formatDay(day: string, language: Language): string {
	return new Date(`${day}T00:00:00Z`).toLocaleDateString(intlLocale(language), {
		timeZone: 'UTC',
		day: 'numeric',
		month: 'long',
		year: 'numeric'
	});
}

/** Each placeholder's value in the language, or null when it is unknown. */
export function placeholderValues(
	context: MessageContext,
	language: Language
): Record<Placeholder, string | null> {
	const { listing } = context;
	const locale = intlLocale(language);

	const names = context.names.map((n) => n?.trim()).filter((n): n is string => Boolean(n));
	// The later of the two dates: the home must be free and the household able to move.
	const days = [listing.available_from, context.targetMoveIn].filter((d): d is string =>
		Boolean(d)
	);
	const moveIn = days.length > 0 ? days.sort().at(-1)! : null;
	const landlord = listing.sources.find((s) => isLandlordSource(s.source) && !isAgency(s.source));

	return {
		address:
			listing.address?.trim() ||
			listing.title?.trim() ||
			listing.area?.trim() ||
			MESSAGE_TEXT[language].theHome,
		rent:
			listing.rent_sek === null
				? null
				: MESSAGE_TEXT[language].rent(listing.rent_sek.toLocaleString(locale)),
		landlord: landlord ? sourceText(landlord.source) : null,
		move_in: moveIn ? formatDay(moveIn, language) : null,
		our_names:
			names.length > 0
				? new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names)
				: null,
		summary_link: context.summaryLink
	};
}

const PLACEHOLDER_PATTERN = /\{([a-z_]+)\}/g;

/**
 * Fills in a template. A line holding a placeholder without a value (no rent
 * known, no share link chosen) is left out, so the message never shows a gap;
 * unknown placeholders stay as typed, so a typo is visible.
 */
export function fillTemplate(body: string, values: Record<Placeholder, string | null>): string {
	const lines: string[] = [];
	for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
		let missing = false;
		const filled = line.replace(PLACEHOLDER_PATTERN, (whole, name: string) => {
			if (!(PLACEHOLDERS as readonly string[]).includes(name)) return whole;
			const value = values[name as Placeholder];
			if (value === null || value === '') {
				missing = true;
				return '';
			}
			return value;
		});
		if (!missing) lines.push(filled.trimEnd());
	}
	// Leaving out a line can leave two blank lines in a row, or one at either end.
	return lines
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** The fields in a template that have no value, whose lines `fillTemplate()` leaves out. */
export function emptyFields(
	body: string,
	values: Record<Placeholder, string | null>
): Placeholder[] {
	return PLACEHOLDERS.filter((name) => !values[name] && body.includes(`{${name}}`));
}

/**
 * The fields in a text that the app does not know, each once: a misspelt one
 * would stand in the message as it was typed.
 */
export function unknownFields(body: string): string[] {
	const names = [...body.matchAll(/\{([^{}\n]{1,40})\}/g)].map((match) => match[1]);
	return [...new Set(names)].filter((name) => !(PLACEHOLDERS as readonly string[]).includes(name));
}

/** Puts a field where the cursor is, or in place of what is marked, with a space before it. */
export function withField(
	body: string,
	field: Placeholder,
	start: number,
	end: number
): { text: string; cursor: number } {
	const before = body.slice(0, start);
	const put = `${before === '' || /[\s(]$/.test(before) ? '' : ' '}{${field}}`;
	return { text: before + put + body.slice(end), cursor: start + put.length };
}

/** The subject line of an email about the listing, in the message's language. */
export function messageSubject(context: MessageContext, language: Language): string {
	const { address } = placeholderValues(context, language);
	return MESSAGE_TEXT[language].subject(address ?? '');
}

/** A mailto: link that opens the member's own email app with the message filled in. */
export function mailtoLink(subject: string, body: string): string {
	// encodeURIComponent, not URLSearchParams: mail apps read "+" as a plus sign.
	return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
		body.replace(/\n/g, '\r\n')
	)}`;
}

/**
 * The member's own text with the summary link changed in place: the old
 * link swapped for the new one, or its line taken out when there is no new
 * one. Null when the old link is not in the text, so the caller fills the
 * template in again instead.
 */
export function swapLink(body: string, from: string | null, to: string | null): string | null {
	if (!from || !body.includes(from)) return null;
	if (to) return body.split(from).join(to);
	// The line that carried the link is about the link, so it goes with it.
	return body
		.split('\n')
		.filter((line) => !line.includes(from))
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** A question to the landlord, in both languages a letter can be written in. */
export type Question = Record<Language, string>;

/** How a letter signs off, so that questions land above it. */
const SIGN_OFF =
	/^(?:(?:med )?vänlig|hälsning|(?:många |bästa |varma )?hälsning|mvh|tack på förhand|(?:kind|best|warm|many) (?:regards|wishes)|regards|yours|sincerely|thank)/i;

/**
 * The letter with the questions as a list above its sign-off, or last when it
 * has none. Those already in it are not added twice, and more questions join
 * the list that is there. Null when there is nothing to add.
 */
export function addQuestions(
	body: string,
	questions: readonly Question[],
	language: Language
): string | null {
	const added = questions
		.map((question) => question[language].trim())
		.filter((question) => question && !body.includes(question))
		.map((question) => `- ${question}`);
	if (added.length === 0) return null;

	const lines = body.trimEnd().split('\n');
	const intro = MESSAGE_TEXT[language].questions;
	const list = lines.indexOf(intro);
	if (list >= 0) {
		let end = list + 1;
		while (lines[end]?.startsWith('- ')) end += 1;
		return lines.toSpliced(end, 0, ...added).join('\n');
	}
	return aboveSignOff(lines, [intro, ...added]);
}

function aboveSignOff(lines: string[], block: string[]): string {
	const signOff = lines.findLastIndex((line) => SIGN_OFF.test(line.trim()));
	// Only near the end: a line that thanks the landlord further up is part of the letter.
	if (signOff > 0 && lines.length - signOff <= 6)
		return lines.toSpliced(signOff, 0, ...block, '').join('\n');
	return [...lines, '', ...block].join('\n').trimStart();
}

/** A letter without the summary link, with a line about it above its sign-off. */
export function addLink(body: string, url: string, language: Language): string {
	const line = MESSAGE_TEXT[language].body.split('\n').find((l) => l.includes('{summary_link}'))!;
	return aboveSignOff(body.trimEnd().split('\n'), [line.replace('{summary_link}', url)]);
}

/** A summary link that stops working within this many days is pointed out (spec 7.6). */
export const LINK_EXPIRY_WARNING_DAYS = 14;

/** Whether a share link expires within LINK_EXPIRY_WARNING_DAYS of now. */
export function expiresSoon(expiresAt: string, now: Date = new Date()): boolean {
	const left = new Date(expiresAt).getTime() - now.getTime();
	return left < LINK_EXPIRY_WARNING_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * The template and language a member last copied or opened a message with,
 * remembered per member (spec 7.6). The built-in template is no row, so it is
 * stored as null.
 */
export function parseChoiceForm(
	form: FormData
): { templateId: string | null; language: Language } | null {
	const template = form.get('template');
	const language = form.get('language');
	if (language !== 'sv' && language !== 'en') return null;
	if (typeof template !== 'string') return null;
	const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
	return { templateId: uuid.test(template) ? template : null, language };
}

/** Whether sending a message should also move the listing to "applied". */
export function shouldMarkApplied(status: ListingStatusName | null | undefined): boolean {
	return !status || status === 'new' || status === 'saved';
}

// ---------------------------------------------------------------------------
// The template form
// ---------------------------------------------------------------------------

export type TemplateField = 'name' | 'body_sv' | 'body_en';
export type TemplateProblem = 'required' | 'too_long' | 'personnummer' | 'empty';
export type TemplateErrors = Partial<Record<TemplateField | 'body', TemplateProblem>>;

export type ParsedTemplate =
	| { ok: true; value: { name: string; body_sv: string | null; body_en: string | null } }
	| { ok: false; errors: TemplateErrors; values: Record<TemplateField, string> };

export function parseTemplateForm(form: FormData): ParsedTemplate {
	const values = {
		name: formText(form, 'name'),
		body_sv: formText(form, 'body_sv'),
		body_en: formText(form, 'body_en')
	};
	const errors: TemplateErrors = {};

	if (!values.name) errors.name = 'required';
	else if (values.name.length > TEMPLATE_LIMITS.name) errors.name = 'too_long';
	else if (hasPersonnummer(values.name)) errors.name = 'personnummer';

	for (const field of ['body_sv', 'body_en'] as const) {
		if (values[field].length > TEMPLATE_LIMITS.body) errors[field] = 'too_long';
		else if (hasPersonnummer(values[field])) errors[field] = 'personnummer';
	}
	if (!values.body_sv && !values.body_en) errors.body = 'empty';

	if (Object.keys(errors).length > 0) return { ok: false, errors, values };
	return {
		ok: true,
		value: {
			name: values.name,
			body_sv: values.body_sv || null,
			body_en: values.body_en || null
		}
	};
}

export type ParsedSentMessage = { ok: true; body: string; markApplied: boolean } | { ok: false };

/** The message a member says they sent, to save as a note (spec 7.6). */
/** The note a sent message is saved as. */
export function sentNote(body: string): string {
	return `${m.message_note_heading()}\n\n${body}`;
}

/** Whether a note is a sent message, saved in either language. */
export function isSentNote(body: string): boolean {
	return (['sv', 'en'] as const).some((locale) =>
		body.startsWith(m.message_note_heading({}, { locale }))
	);
}

export function parseSentForm(form: FormData): ParsedSentMessage {
	const body = formText(form, 'body');
	if (!body || body.length > MESSAGE_MAX) return { ok: false };
	return { ok: true, body, markApplied: form.get('applied') === 'on' };
}

// ---------------------------------------------------------------------------
// The composer's text, kept on the device for a week
// ---------------------------------------------------------------------------

/**
 * What the composer keeps per listing in the browser (localStorage), so a
 * member who leaves to paste the message at the source, or finishes it
 * tomorrow, comes back to their own text and the "Did you send it?" step. It
 * never leaves the device, is dropped after a week and is cleared at sign-out
 * (`dropKeptMessages()` on the login page).
 */
export type StoredMessage = {
	/** When the text was last changed, for how long it is kept. */
	at: number;
	body: string;
	templateId: string;
	language: Language;
	linkId: string;
	/** The member copied the message or opened it somewhere: offer to save it as sent. */
	offered: boolean;
	/** When that was. */
	offeredAt: number;
	/** The app's short letter that the text began as; null for a template's. */
	short: ShortLetter | null;
	/**
	 * Steps back, newest last: what refills and AI drafts replaced, each with
	 * the choices it was written under. At most UNDO_DEPTH.
	 */
	undo: StoredUndo[];
};

/** How many steps back the composer keeps. */
export const UNDO_DEPTH = 3;

/** The undo steps with one more on top, the oldest dropped past UNDO_DEPTH. */
export function pushUndo(steps: StoredUndo[], step: StoredUndo): StoredUndo[] {
	return [...steps, step].slice(-UNDO_DEPTH);
}

const UNDO_REASONS = ['refill', 'draft', 'questions', 'goOn', 'followUp'] as const;
/** What replaced the text: a refill, an AI draft, questions added to it, or the letter after a viewing. */
export type UndoReason = (typeof UNDO_REASONS)[number];

export type StoredUndo = {
	text: string;
	templateId: string;
	language: Language;
	linkId: string;
	/** As in StoredMessage. */
	short: ShortLetter | null;
	reason: UndoReason;
};

/**
 * How long a kept text may be. Above MESSAGE_MAX, so text the member wrote
 * past the limit comes back to be shortened instead of being lost.
 */
const STORED_MAX = MESSAGE_MAX * 4;
const STORED_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const STORED_PREFIX = 'flyttapp:message:';

/** Per member as well as per listing: two members may share a device. */
export function storedMessageKey(userId: string, listingId: string): string {
	return `${STORED_PREFIX}${userId}:${listingId}`;
}

/** Removes letters kept on this device: those past their week, or every one when signed out. */
export function dropKeptMessages(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(STORED_PREFIX)) continue;
		const kept =
			which === 'old' &&
			parseStoredMessage(storage.getItem(key), { templateIds: [], linkIds: [] }, now);
		if (!kept) storage.removeItem(key);
	}
}

/**
 * The stored composer state, or null when there is none or it does not fit
 * any more (a deleted template or link falls back to the first one).
 */
export function parseStoredMessage(
	raw: string | null,
	known: { templateIds: string[]; linkIds: string[] },
	now = Date.now()
): StoredMessage | null {
	if (!raw) return null;
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof value !== 'object' || value === null) return null;
	const v = value as Record<string, unknown>;
	if (typeof v.body !== 'string' || !v.body.trim() || v.body.length > STORED_MAX) return null;
	if (typeof v.at !== 'number' || now - v.at >= STORED_DAYS * DAY_MS) return null;
	return {
		at: v.at,
		body: v.body,
		...storedChoices(v, known),
		offered: v.offered === true,
		offeredAt: typeof v.offeredAt === 'number' ? v.offeredAt : v.at,
		// An older version kept one step as an object.
		undo: (Array.isArray(v.undo) ? v.undo : [v.undo])
			.map((step) => parseStoredUndo(step, known))
			.filter((step): step is StoredUndo => step !== null)
			.slice(-UNDO_DEPTH)
	};
}

function storedChoices(
	v: Record<string, unknown>,
	known: { templateIds: string[]; linkIds: string[] }
): Pick<StoredMessage, 'templateId' | 'language' | 'linkId' | 'short'> {
	return {
		templateId:
			typeof v.templateId === 'string' && known.templateIds.includes(v.templateId)
				? v.templateId
				: (known.templateIds[0] ?? ''),
		language: v.language === 'en' ? 'en' : 'sv',
		linkId: typeof v.linkId === 'string' && known.linkIds.includes(v.linkId) ? v.linkId : '',
		short: SHORT_LETTERS.find((kind) => kind === v.short) ?? null
	};
}

function parseStoredUndo(
	value: unknown,
	known: { templateIds: string[]; linkIds: string[] }
): StoredUndo | null {
	if (typeof value !== 'object' || value === null) return null;
	const v = value as Record<string, unknown>;
	if (typeof v.text !== 'string' || !v.text.trim() || v.text.length > STORED_MAX) return null;
	const reason = UNDO_REASONS.find((known) => known === v.reason);
	if (!reason) return null;
	return { text: v.text, ...storedChoices(v, known), reason };
}
