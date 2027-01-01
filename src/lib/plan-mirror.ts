import type { Place, PlanScale, Point } from '#lib/furniture.ts';
import type { Materials, MaterialsState } from '#lib/plan-materials.ts';
import type { Line } from '#lib/plan-model.ts';
import type { ComparedState } from '#lib/plan-photos.ts';
import type { PlanReading, ReadingState } from '#lib/plan-reading.ts';

/**
 * A floor plan that is the mirror image of the home (spec 7.21). Everything is saved as it is on
 * the landlord's drawing, and turned here on its way to and from a page, so mirroring changes
 * nothing that is saved and mirroring back gives exactly what was. Each function undoes itself.
 */

/** Without the noise of subtracting, which would make a door's place another than the saved one. */
const flip = (x: number) => Math.round((1 - x) * 1e6) / 1e6;

export const mirrorPoint = <T extends Point>(at: T): T => ({ ...at, x: flip(at.x) });

/** A room, a wardrobe or a worktop: its left side becomes its right one. */
export const mirrorBox = <T extends { x1: number; x2: number }>(box: T): T => ({
	...box,
	x1: flip(box.x2),
	x2: flip(box.x1)
});

export const mirrorLine = (line: Line): Line => ({
	...line,
	x1: flip(line.x1),
	x2: flip(line.x2)
});

export const mirrorScale = <T extends Pick<PlanScale, 'ax' | 'bx'>>(scale: T): T => ({
	...scale,
	ax: flip(scale.ax),
	bx: flip(scale.bx)
});

/** Degrees clockwise are as many the other way in a mirror. */
export const mirrorTurn = (turn: number) => (360 - turn) % 360;

export const mirrorPlace = <T extends Place>(place: T): T => ({
	...mirrorPoint(place),
	turn: mirrorTurn(place.turn)
});

/** A measurement is known by a point in its room, or by nothing but the room's name. */
export const mirrorMeasure = <T extends { x: number | null }>(measure: T): T => ({
	...measure,
	x: measure.x === null ? null : flip(measure.x)
});

export const mirrorMaterials = ({ rooms, kitchen }: Materials): Materials => ({
	rooms: rooms.map(mirrorPoint),
	kitchen: kitchen && { ...kitchen, units: kitchen.units.map(mirrorBox) }
});

export const mirrorReading = (reading: PlanReading): PlanReading => ({
	...reading,
	scale: reading.scale && mirrorScale(reading.scale),
	rooms: reading.rooms.map(mirrorBox),
	doors: reading.doors.map(mirrorPoint),
	furniture: reading.furniture?.map(mirrorBox) ?? null,
	wardrobes: reading.wardrobes?.map(mirrorBox) ?? null,
	windows: reading.windows?.map(mirrorLine) ?? null,
	north: reading.north === null ? null : mirrorTurn(reading.north)
});

/** What a page knows of a reading, or is answered when it asks for one. */
export const turnState = (state: ReadingState): ReadingState =>
	state.status === 'done' ? { ...state, reading: mirrorReading(state.reading) } : state;
export const turnMaterials = (state: MaterialsState): MaterialsState =>
	state.status === 'done' ? { ...state, materials: mirrorMaterials(state.materials) } : state;

export const turnCompared = (state: ComparedState): ComparedState =>
	state.status === 'done'
		? {
				...state,
				compared: {
					...state.compared,
					found: state.compared.found.map((one) => ({
						...one,
						at: mirrorPoint(one.at),
						room: mirrorPoint(one.room)
					}))
				}
			}
		: state;

/** `turn(value, mirrorBox)` where a drawing may be mirrored: null stays null. */
export const turnIf =
	(mirrored: boolean) =>
	<T>(value: T, how: (value: NonNullable<T>) => T): T =>
		mirrored && value !== null && value !== undefined ? how(value) : value;
