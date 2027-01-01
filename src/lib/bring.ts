/**
 * What friends bring to a move (issue #455, spec 7.19): the cars and tools the household
 * asks for, things on the list "To buy" that someone can bring instead, and what they want
 * to eat. Pure, so it is tested.
 */
import { formText } from '#lib/form.ts';
import { hasPersonnummer, standing, type InvitePerson } from '#lib/invite.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, MoveBring, MoveThing } from '#lib/supabase/database.types.ts';

/** As the database has them, in the order the pages list them. */
export const VEHICLES = ['car', 'van', 'trailer'] as const satisfies MoveThing[];
export const TOOLS = [
	'hand_truck',
	'straps',
	'blankets',
	'drill',
	'cleaning'
] as const satisfies MoveThing[];
export const THINGS = [...VEHICLES, ...TOOLS] as const;
export const BRING_LIMITS = { own: 60, food: 100, question: 120 } as const;

const isTool = (thing: MoveThing) => (TOOLS as readonly MoveThing[]).includes(thing);
const isThing = (value: unknown): value is MoveThing => THINGS.includes(value as MoveThing);
const names: Record<MoveThing, (args: object, options: { locale: Language }) => string> = {
	car: m.bring_car,
	van: m.bring_van,
	trailer: m.bring_trailer,
	hand_truck: m.bring_hand_truck,
	straps: m.bring_straps,
	blankets: m.bring_blankets,
	drill: m.bring_drill,
	cleaning: m.bring_cleaning
};
export const thingName = (thing: MoveThing, locale: Language) => names[thing]({}, { locale });

/** "Stege", or "Flyttkartong × 20" as on the list. */
export const itemName = ({ name, quantity }: { name: string; quantity: number | null }) =>
	(quantity ?? 1) > 1 ? `${name} × ${quantity}` : name;

/** In the order of the list, as they stand in a sentence. */
const thingNames = (things: readonly MoveThing[], locale: Language) =>
	THINGS.filter((thing) => things.includes(thing)).map((thing) =>
		thingName(thing, locale).toLocaleLowerCase(locale)
	);

/** All that a friend brings, in words. */
export const broughtBy = (
	said: { things: readonly MoveThing[]; own: string | null; items: readonly string[] },
	locale: Language
): string[] => [...thingNames(said.things, locale), ...(said.own ? [said.own] : []), ...said.items];

/** The same, as the friend's own page has it. */
export const iBring = ({ things, own, items }: MoveBring, locale: Language) =>
	broughtBy({ things, own, items: items.filter(({ mine }) => mine).map(itemName) }, locale);

/** Whether there is anything to ask, or to show. */
export const hasBring = (bring: MoveBring, locale: Language): boolean =>
	bring.asks.length > 0 ||
	bring.items.length > 0 ||
	bring.food_question !== null ||
	iBring(bring, locale).length > 0;

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------

const all = (form: FormData, field: string) =>
	form.getAll(field).filter((one): one is string => typeof one === 'string');
const line = (form: FormData, field: string) => formText(form, field).replace(/\s+/g, ' ');

export type BringProblem = 'own' | 'food';
export type BringValues = {
	things: MoveThing[];
	own: string;
	food: string;
	/** Only what was changed on the form: the other side may have changed the rest meanwhile. */
	take: string[];
	leave: string[];
};

/** What a friend brings and eats, from their own page or as a member writes it down. */
export function parseBringForm(form: FormData): {
	values: BringValues;
	error: BringProblem | null;
} {
	const [had, items] = [all(form, 'had-item'), all(form, 'item')];
	const values = {
		things: all(form, 'thing').filter(isThing),
		own: line(form, 'own'),
		food: line(form, 'food'),
		take: items.filter((id) => !had.includes(id)),
		leave: had.filter((id) => !items.includes(id))
	};
	return {
		values,
		error:
			values.own.length > BRING_LIMITS.own || hasPersonnummer(values.own)
				? 'own'
				: values.food.length > BRING_LIMITS.food || hasPersonnummer(values.food)
					? 'food'
					: null
	};
}

/** Where a friend's browser keeps what is ticked and not sent, by the page's address. */
export const BRING_DRAFT = 'helper-brings:';

/** What the household asks for; the question is null when it does not ask about food. */
export type AsksValues = {
	asks: MoveThing[];
	question: string | null;
	/** The answers were to another question: take them away. */
	again: boolean;
	/** On the list "To buy", now for friends to bring, or not any more. */
	take: string[];
	leave: string[];
};
export function parseAsksForm(form: FormData): { ok: true; values: AsksValues } | { ok: false } {
	const [had, items] = [all(form, 'had-item'), all(form, 'item')];
	const values = {
		asks: all(form, 'ask').filter(isThing),
		question: null,
		again: false,
		take: items.filter((id) => !had.includes(id)),
		leave: had.filter((id) => !items.includes(id))
	};
	if (form.get('food') !== 'yes') return { ok: true, values };
	const question = line(form, 'question');
	if (!question || question.length > BRING_LIMITS.question || hasPersonnummer(question))
		return { ok: false };
	return { ok: true, values: { ...values, question, again: form.get('again') === 'yes' } };
}

// ---------------------------------------------------------------------------
// What the members see
// ---------------------------------------------------------------------------

/** A thing on the list "To buy" that friends are asked for. */
export type AskedItem = {
	id: string;
	name: string;
	quantity: number | null;
	brought_by: string | null;
};
type Bringer = Pick<InvitePerson, 'id' | 'name' | 'parts' | 'unconfirmed' | 'declined'> & {
	brings: MoveThing[];
	brings_own: string | null;
	food: string | null;
};

/** Who counts: they come, also to the days that have been moved. */
export const comes = (person: Bringer) => standing(person) === 'coming';

/** What one of them brings, in words. */
export const personBrings = (
	{ id, brings, brings_own }: Pick<Bringer, 'id' | 'brings' | 'brings_own'>,
	items: readonly AskedItem[],
	locale: Language
) =>
	broughtBy(
		{
			things: brings,
			own: brings_own,
			items: items.filter(({ brought_by }) => brought_by === id).map(itemName)
		},
		locale
	);

/**
 * What is asked for that nobody brings, once somebody comes. Who has not said whether a new
 * day suits them still has what they took.
 */
export function lacking(
	people: readonly Bringer[],
	items: readonly AskedItem[],
	asks: readonly MoveThing[],
	locale: Language
): { missing: string[]; needed: string[] } {
	if (!people.some(comes)) return { missing: [], needed: [] };
	const brought = people.flatMap(({ brings }) => brings);
	const left = items.filter(({ brought_by }) => brought_by === null).map(itemName);
	const of = (some: readonly MoveThing[]) => [
		...thingNames(
			some.filter((thing) => asks.includes(thing) && !brought.includes(thing)),
			locale
		),
		...left
	];
	// A car is good to know of; to ask for again is only what is needed.
	return { missing: of(THINGS), needed: of(TOOLS) };
}

export type BringRow = {
	thing: string;
	/** Who brings it; nobody yet when it is empty. */
	who: string[];
	/** Something the move needs. A car is good to know of, and no lack. */
	needed: boolean;
};
/** Each thing and who brings it: what is still needed first, then the cars nobody has. */
export function bringRows(
	people: readonly Bringer[],
	items: readonly AskedItem[],
	asks: readonly MoveThing[],
	locale: Language
): BringRow[] {
	const nameOf = (id: string | null) => people.filter((one) => one.id === id);
	const row = (thing: string, by: readonly Bringer[], needed: boolean): BringRow => ({
		thing,
		who: by.map(({ name }) => name),
		needed: needed && by.length === 0
	});
	const rows = [
		...THINGS.map((thing) => ({
			thing,
			by: people.filter(({ brings }) => brings.includes(thing))
		}))
			.filter(({ thing, by }) => asks.includes(thing) || by.length > 0)
			.map(({ thing, by }) => row(thingName(thing, locale), by, isTool(thing))),
		...items.map((item) => row(itemName(item), nameOf(item.brought_by), true)),
		...people.flatMap((one) => (one.brings_own ? [row(one.brings_own, [one], false)] : []))
	];
	const rank = ({ who, needed }: BringRow) => (needed ? 0 : who.length === 0 ? 1 : 2);
	return rows.sort((a, b) => rank(a) - rank(b));
}

/** All that is asked for, in words. */
export const askedFor = (
	asks: readonly MoveThing[],
	items: readonly AskedItem[],
	locale: Language
) => [...thingNames(asks, locale), ...items.map(itemName)];

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('sv');

/** What to order: the same answers together, the most wanted first, and who has not said. */
export function foodOrder(people: readonly Bringer[]) {
	const lines = new Map<string, { food: string; names: string[] }>();
	const coming = people.filter(comes);
	for (const { name, food } of coming) {
		if (!food) continue;
		const there = lines.get(plain(food));
		if (there) there.names.push(name);
		else lines.set(plain(food), { food, names: [name] });
	}
	return {
		lines: [...lines.values()].sort((a, b) => b.names.length - a.names.length),
		none: coming.filter(({ food }) => food === '').map(({ name }) => name),
		missing: coming.filter(({ food }) => food === null).map(({ name }) => name)
	};
}

/** "2 × Vesuvio (Kim, Lo)", a line for each. */
export const orderLine = ({ food, names }: { food: string; names: readonly string[] }) =>
	`${names.length} × ${food} (${names.join(', ')})`;
