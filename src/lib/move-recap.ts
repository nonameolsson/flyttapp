/**
 * The recap of a move (issue #436, spec 7.19): its photos in the order of the day, a few
 * moments from the ticks between them, and the numbers. Pure; private.recap_numbers() decides
 * which numbers enough ticks stand behind, and says no date.
 */
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	Language,
	RecapNumbers,
	RecapPhoto,
	RecapTime
} from '#lib/supabase/database.types.ts';
import { isPhotoId } from '#lib/viewing/photo.ts';

export const RECAP_DAYS = 30;
/** As move_recap's own check. */
export const MAX_RECAP_PHOTOS = 200;
export const MAX_RECAP_GREETING = 1000;

export type Moment = 'first' | 'half' | 'last';
export type RecapItem =
	{ kind: 'photos'; photos: RecapPhoto[] } | { kind: 'moment'; moment: Moment; time: string };
/**
 * A day of the move, or what is from before or after it, or has no time (null). `day` counts
 * the days of the move that there is something from.
 */
export type RecapDay = { when: RecapPhoto['when']; day: number | null; items: RecapItem[] };

const MOMENTS: Moment[] = ['first', 'half', 'last'];
const inOrder = (a: RecapTime, b: RecapTime) => a.day - b.day || a.time.localeCompare(b.time);
const isTimed = (photo: RecapPhoto): photo is RecapPhoto & RecapTime =>
	photo.day !== null && photo.time !== null;

/** The cover, and the rest as the days went: a photo is never there twice. */
export function recapOf(
	photos: readonly RecapPhoto[],
	coverId: string | null,
	numbers: RecapNumbers | null
): { cover: RecapPhoto | null; days: RecapDay[] } {
	const cover = photos.find(({ id }) => id === coverId) ?? photos[0] ?? null;
	const rest = photos.filter((photo) => photo !== cover);
	type Timed = RecapTime & { moment?: Moment; photo?: RecapPhoto };
	const timed: Timed[] = [
		...MOMENTS.flatMap((moment) => {
			const at = numbers?.[moment];
			return at ? [{ ...at, moment }] : [];
		}),
		...rest
			.filter(isTimed)
			.map((photo) => ({ day: photo.day, time: photo.time, when: photo.when, photo }))
	].sort(inOrder);

	// Counted with the cover, so that its day keeps its number.
	const moving = [
		...new Set(
			[...timed, ...photos.filter(isTimed)].filter(({ when }) => when === 'move').map((t) => t.day)
		)
	].sort((a, b) => a - b);
	const days: (RecapDay & { on: string })[] = [];
	const add = (at: RecapTime | null, item: RecapItem) => {
		const when = at?.when ?? null;
		const day = at && when === 'move' ? moving.indexOf(at.day) + 1 : null;
		const on = `${when} ${day}`;
		let last = days.at(-1);
		if (!last || last.on !== on) {
			last = { on, when, day, items: [] };
			days.push(last);
		}
		const before = last.items.at(-1);
		if (item.kind === 'photos' && before?.kind === 'photos') before.photos.push(...item.photos);
		else last.items.push(item);
	};
	for (const { moment, photo, ...at } of timed) {
		if (moment) add(at, { kind: 'moment', moment, time: at.time });
		else if (photo) add(at, { kind: 'photos', photos: [photo] });
	}
	for (const photo of rest.filter((one) => !isTimed(one)))
		add(null, { kind: 'photos', photos: [photo] });
	return { cover, days: days.map(({ when, day, items }) => ({ when, day, items })) };
}

/** What a part of the page is called; empty where there is only the move itself. */
export function daySays(
	{ when, day }: Pick<RecapDay, 'when' | 'day'>,
	days: readonly Pick<RecapDay, 'when' | 'day'>[],
	locale: Language
): string {
	const options = { locale };
	if (days.length < 2) return '';
	if (when === null) return m.recap_more({}, options);
	if (when === 'before') return m.recap_before({}, options);
	if (when === 'after') return m.recap_after({}, options);
	// A number tells days apart, also when the cover is all there is from another.
	return days.filter((one) => one.when === 'move').length > 1 || (day ?? 0) > 1
		? m.recap_day({ n: day ?? 1 }, options)
		: m.recap_moving({}, options);
}

export const momentSays = (moment: Moment, locale: Language): string =>
	({ first: m.recap_first, half: m.recap_half, last: m.recap_last })[moment]({}, { locale });

/** "8 tim 25 min". */
export function lasted(minutes: number, locale: Language): string {
	const [hours, left] = [Math.floor(minutes / 60), minutes % 60];
	return [
		hours > 0 && m.recap_hours({ count: hours }, { locale }),
		left > 0 && m.recap_minutes({ count: left }, { locale })
	]
		.filter(Boolean)
		.join(' ');
}

/** The numbers there are, each with what it counts. Empty when nothing was ticked. */
export function numbersSay(
	numbers: RecapNumbers | null,
	locale: Language
): { figure: string; what: string }[] {
	if (!numbers) return [];
	const { boxes, rooms, pieces, minutes } = numbers;
	const options = { locale };
	const count = (
		of: number | null,
		one: (inputs: object, options: { locale: Language }) => string,
		more: (inputs: object, options: { locale: Language }) => string
	) => (of ? [{ figure: String(of), what: (of === 1 ? one : more)({}, options) }] : []);
	return [
		...count(boxes, m.recap_box, m.recap_boxes),
		...count(rooms, m.recap_room, m.recap_rooms),
		...count(pieces, m.recap_piece, m.recap_pieces),
		...(minutes ? [{ figure: lasted(minutes, locale), what: m.recap_lasted({}, options) }] : [])
	];
}

export type RecapValues = {
	photos: string[];
	cover: string | null;
	greeting: string;
	language: Language;
	numbers: boolean;
};
export type RecapProblem = 'photos' | 'greeting' | 'checked';

export function parseRecapForm(
	form: FormData
): { ok: true; values: RecapValues } | { ok: false; values: RecapValues; problem: RecapProblem } {
	const photos = [...new Set(form.getAll('photo').map(String).filter(isPhotoId))];
	const cover = formText(form, 'cover');
	const values: RecapValues = {
		photos,
		cover: photos.includes(cover) ? cover : null,
		greeting: formText(form, 'greeting').replace(/\r\n/g, '\n').trim(),
		language: formText(form, 'language') === 'en' ? 'en' : 'sv',
		numbers: form.has('numbers')
	};
	const fail = (problem: RecapProblem) => ({ ok: false as const, values, problem });
	if (photos.length === 0 || photos.length > MAX_RECAP_PHOTOS) return fail('photos');
	// Count characters as the database does, not UTF-16 units.
	if ([...values.greeting].length > MAX_RECAP_GREETING) return fail('greeting');
	if (!form.has('checked')) return fail('checked');
	return { ok: true, values };
}
