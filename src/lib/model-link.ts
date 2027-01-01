/** A home in 3D shared by link (spec 7.21, issue #350). Pure, so it is tested. */
import { formText } from '#lib/form.ts';
import { parseRooms, roomCm, type Furniture, type Place, type Room } from '#lib/furniture.ts';
import { looksOf, parseMaterials } from '#lib/plan-materials.ts';
import { ceilingOf, correctPlan } from '#lib/plan-measure.ts';
import {
	mirrorBox,
	mirrorLine,
	mirrorMaterials,
	mirrorMeasure,
	mirrorPlace,
	mirrorPoint,
	mirrorScale,
	turnIf
} from '#lib/plan-mirror.ts';
import { homeModel } from '#lib/plan-model.ts';
import { SHORTLIST_DAYS, SHORTLIST_LIMITS } from '#lib/shortlist.ts';
import type { Language, SharedModelHome } from '#lib/supabase/database.types.ts';

/** As long as a shared list of homes works. */
export const MODEL_LINK_DAYS = SHORTLIST_DAYS;
export const MAX_MODEL_LINK_NAME = 100;
export const MAX_MODEL_LINK_GREETING = SHORTLIST_LIMITS.greeting;
/** A drawing's width over its height, as the database takes it. */
const RATIO = { min: 0.05, max: 20 };

export type ModelLinkValues = {
	name: string;
	greeting: string;
	days: string;
	language: Language;
	ad: boolean;
};
export type ModelLinkProblem = 'name' | 'greeting' | 'days' | 'drawing';

export function parseModelLinkForm(
	form: FormData
):
	| { ok: true; values: ModelLinkValues; plan: string; days: number; ratio: number }
	| { ok: false; values: ModelLinkValues; problem: ModelLinkProblem } {
	const values: ModelLinkValues = {
		name: formText(form, 'name').trim(),
		greeting: formText(form, 'greeting').replace(/\r\n/g, '\n').trim(),
		days: formText(form, 'days').trim(),
		language: formText(form, 'language') === 'en' ? 'en' : 'sv',
		ad: form.has('ad')
	};
	const fail = (problem: ModelLinkProblem) => ({ ok: false as const, values, problem });
	// Count characters as the database does, not UTF-16 units.
	if (!values.name || [...values.name].length > MAX_MODEL_LINK_NAME) return fail('name');
	if ([...values.greeting].length > MAX_MODEL_LINK_GREETING) return fail('greeting');
	const days = /^\d{1,3}$/.test(values.days) ? Number(values.days) : 0;
	if (days < MODEL_LINK_DAYS.min || days > MODEL_LINK_DAYS.max) return fail('days');
	const plan = formText(form, 'plan');
	const ratio = Number(formText(form, 'ratio'));
	if (!plan || !(ratio >= RATIO.min && ratio <= RATIO.max)) return fail('drawing');
	return { ok: true, values, plan, days, ratio };
}

/**
 * What the 3D view needs, from what the database gives for a link. Null when there is nothing
 * to show, as when the rooms have been taken away since the link was made.
 */
export function sharedHome(model: SharedModelHome | null, ratio: number, locale: Language) {
	const turn = turnIf(model?.mirrored ?? false);
	const boxes = (rooms: Room[] | null) => (rooms ?? []).map((room) => turn(room, mirrorBox));
	const drawn = boxes(parseRooms(model?.rooms));
	if (!model || drawn.length === 0) return null;
	// What is measured in the home corrects the drawing, as in the app.
	const measures = model.measures.map((measure) => ({
		...turn(measure, mirrorMeasure),
		plan_url: ''
	}));
	const { rooms, drawingCm } = correctPlan(drawn, measures, turn(model.scale, mirrorScale), ratio);
	if (!drawingCm) return null;
	const [own, read] = [model.materials, model.materials_read].map((saved) =>
		turn(parseMaterials(saved), mirrorMaterials)
	);
	const metres = (cm: number) =>
		(cm / 100).toLocaleString(locale === 'sv' ? 'sv-SE' : 'en-GB', {
			minimumFractionDigits: 1,
			maximumFractionDigits: 1
		});
	const pieces: { piece: Furniture; place: Place }[] = model.furniture.map(
		({ name, width_cm, depth_cm, height_cm, x, y, turn: way }, i) => ({
			// Only to tell them apart on the page.
			piece: { id: String(i), name, width_cm, depth_cm, height_cm },
			place: turn({ x, y, turn: way }, mirrorPlace)
		})
	);
	return {
		rooms,
		/** Each room's sides in metres, in the rooms' order. */
		sizes: rooms.map((room) => {
			const { width, depth } = roomCm(room, drawingCm, ratio);
			return { width: metres(width), depth: metres(depth) };
		}),
		home: homeModel(
			rooms,
			model.doors.map((door) => turn(door, mirrorPoint)),
			drawingCm,
			ratio,
			boxes(parseRooms(model.wardrobes)),
			model.windows.map((line) => turn(line, mirrorLine))
		),
		hasDoors: model.doors.length > 0,
		drawingCm,
		ratio,
		/** How high the ceiling is, in cm, when it is measured. */
		ceiling: ceilingOf(model.measures),
		pieces,
		// What the household has corrected counts before what AI read, as in the app.
		looks: looksOf(rooms, {
			rooms: [...(own?.rooms ?? []), ...(read?.rooms ?? [])],
			kitchen: null
		}),
		kitchen: own?.kitchen ?? read?.kitchen ?? null
	};
}
export type SharedHome = NonNullable<ReturnType<typeof sharedHome>>;
