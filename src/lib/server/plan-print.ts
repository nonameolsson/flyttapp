import type { SupabaseClient } from '@supabase/supabase-js';
import { parseRooms, reach, type Room } from '#lib/furniture.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { listingName } from '#lib/listings/labels.ts';
import { coverDrawn } from '#lib/plan-clear.ts';
import {
	onPaper,
	partToPrint,
	furnishingOf,
	numberFurniture,
	type Furnishing,
	type FurnishingPrint,
	type PlanToPrint,
	type PrintedPlan
} from '#lib/plan-print.ts';
import { mirrorBox, mirrorMeasure, mirrorPlace, mirrorScale, turnIf } from '#lib/plan-mirror.ts';
import { correctPlan } from '#lib/plan-measure.ts';
import { pictureInfo, savedReading } from '#lib/plan-reading.ts';
import type { Database, Json } from '#lib/supabase/database.types.ts';
import { loadMeasures } from './plan-measures.ts';
import { planPicture } from './plan-picture.ts';

/**
 * What the furniture plan on paper is made from (spec 7.21, 7.19): the home's
 * measured drawings, where the furniture stands and each drawing in black and
 * white. Nothing of it is stored. Row-level security limits every query to the
 * household, so another's home is not found.
 */

type Client = SupabaseClient<Database>;

/** A drawing's rooms: the members' own, else as AI read them. */
export function roomsOf(
	url: string,
	own: { plan_url: string; rooms: Json }[],
	readings: { plan_url: string; reading: Json | null }[]
): Room[] {
	const of = <T extends { plan_url: string }>(rows: T[]) =>
		rows.find((row) => row.plan_url === url);
	return parseRooms(of(own)?.rooms) ?? savedReading(of(readings)?.reading)?.rooms ?? [];
}

/** What there is to print, for the moving plan. Only logged when it cannot be told. */
export async function loadFurnishingState(
	supabase: Client,
	listing: string,
	sources: { floor_plans: Json | null }[]
): Promise<Furnishing> {
	const plans = floorPlansOf(listing, sources);
	if (plans.length === 0) return furnishingOf([], []);
	const [coming, scales, places, rooms, readings, measures] = await Promise.all([
		supabase.from('furniture').select('id').eq('coming', true),
		supabase.from('plan_scale').select('plan_url').eq('listing_id', listing),
		supabase.from('furniture_place').select('plan_url, furniture_id').eq('listing_id', listing),
		supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', listing),
		supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', listing),
		loadMeasures(supabase, listing)
	]);
	if (!measures) return furnishingOf([], []);
	if (coming.error || scales.error || places.error || rooms.error || readings.error) {
		const failed = coming.error ?? scales.error ?? places.error ?? rooms.error ?? readings.error;
		console.error('Loading whether furniture is placed failed', failed?.message);
		return furnishingOf([], []);
	}
	return furnishingOf(
		plans.map(({ url }) => ({
			measured: [...scales.data, ...measures].some((row) => row.plan_url === url),
			hasRooms: roomsOf(url, rooms.data, readings.data).length > 0,
			placed: places.data.filter((row) => row.plan_url === url).map((row) => row.furniture_id)
		})),
		coming.data.map(({ id }) => id)
	);
}

/**
 * The home's name and its numbered furniture; null when there is no such home,
 * or none of its drawings has a scale. Only drawings that something stands on
 * are printed, and the first measured one while nothing does.
 */
export async function loadFurnishing(
	supabase: Client,
	id: string
): Promise<{ home: string; print: FurnishingPrint } | 'failed' | null> {
	const [listing, furniture, scales, places, rooms, readings, cleared, turned, measures] =
		await Promise.all([
			supabase
				.from('listing')
				.select('id, title, address, type, listing_source (floor_plans:raw_payload->floorPlans)')
				.eq('id', id)
				.maybeSingle(),
			supabase
				.from('furniture')
				.select('id, name, width_cm, depth_cm')
				// What stays behind is not for those who carry.
				.eq('coming', true)
				.order('created_at')
				.order('name')
				.order('id'),
			supabase
				.from('plan_scale')
				.select('plan_url, ax, ay, bx, by, length_cm')
				.eq('listing_id', id),
			supabase
				.from('furniture_place')
				.select('plan_url, furniture_id, x, y, turn')
				.eq('listing_id', id),
			supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', id),
			supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', id),
			supabase.from('plan_cleared').select('plan_url, pieces').eq('listing_id', id),
			supabase.from('plan_correction').select('plan_url, mirrored').eq('listing_id', id),
			loadMeasures(supabase, id)
		]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') return null;
	// A list without its rooms, or with furniture left out, is worse than none.
	const failed = [listing, furniture, scales, places, rooms, readings, cleared, turned].find(
		({ error }) => error
	)?.error;
	if (failed) {
		console.error('Loading a furniture plan to print failed', failed.message);
		return 'failed';
	}
	if (!measures) return 'failed';
	if (!listing.data) return null;

	const measured = floorPlansOf(id, listing.data.listing_source).flatMap(
		({ url }, i): PlanToPrint[] => {
			const scale = scales.data?.find((row) => row.plan_url === url) ?? null;
			const lengths = measures.filter((row) => row.plan_url === url);
			if (!scale && lengths.length === 0) return [];
			const reading = savedReading(readings.data?.find((row) => row.plan_url === url)?.reading);
			const mirrored = turned.data?.some((row) => row.plan_url === url && row.mirrored) ?? false;
			const turn = turnIf(mirrored);
			const all = (boxes: Room[]) => boxes.map((box) => turn(box, mirrorBox));
			return [
				{
					url,
					drawing: i + 1,
					mirrored,
					scale: turn(scale, mirrorScale),
					measures: lengths.map((measure) => turn(measure, mirrorMeasure)),
					rooms: all(roomsOf(url, rooms.data ?? [], readings.data ?? [])),
					drawn: all(
						parseRooms(cleared.data?.find((row) => row.plan_url === url)?.pieces) ??
							reading?.furniture ??
							[]
					),
					places: new Map(
						(places.data ?? [])
							.filter(
								(place) =>
									place.plan_url === url &&
									furniture.data?.some(({ id }) => id === place.furniture_id)
							)
							.map((place) => {
								const { x, y, turn: way } = turn(place, mirrorPlace);
								return [place.furniture_id, { x, y, turn: way }];
							})
					)
				}
			];
		}
	);
	if (measured.length === 0) return null;
	const used = measured.filter((plan) => plan.places.size > 0);
	return {
		home: listingName(listing.data),
		print: numberFurniture(used.length > 0 ? used : measured.slice(0, 1), furniture.data ?? [])
	};
}

/** A drawing for the paper: the part of it that anything is drawn on, in black and white. */
export type PrintPicture = {
	jpeg: Uint8Array;
	/** Which part of the whole drawing it is, as shares of it. */
	part: { x1: number; y1: number; x2: number; y2: number };
	/** The whole drawing's width over its height. */
	ratio: number;
	/** How wide the whole drawing is in reality. */
	drawingCm: number;
};

/** Sharp on paper: about 220 dots per inch along an A4's long side. */
const LONG_SIDE_PX = 2400;
/** The darkest the drawing gets, so that the furniture's own lines are the blackest. */
const DARKEST = 70;

/** A floor lighter than this becomes white: it says nothing on paper, and takes ink. */
const LIGHT = 120;
/** So much of a floor's own tone is all of it, as boards and tiles are not of one tone. */
const EVEN = 0.92;

/**
 * The tone of the floor that each pixel is on: what most of what is around it has,
 * whatever thin lines and letters are drawn there.
 */
async function toneUnder(grey: Uint8Array, { width, height }: { width: number; height: number }) {
	const { default: sharp } = await import('sharp');
	const small = await sharp(grey, { raw: { width, height, channels: 1 } })
		.resize({ width: 300, height: 300, fit: 'inside', withoutEnlargement: true })
		.median(9)
		.toColourspace('b-w')
		.raw()
		.toBuffer({ resolveWithObject: true });
	return sharp(small.data, {
		raw: { width: small.info.width, height: small.info.height, channels: 1 }
	})
		.resize({ width, height, fit: 'fill' })
		.toColourspace('b-w')
		.raw()
		.toBuffer();
}

/**
 * A picture without its colours and without the furniture drawn on it. It is
 * turned as its camera says, as a browser does, since every place on it is a
 * share of what the member sees.
 */
export async function printPicture(
	file: Uint8Array,
	{ drawn, rooms, scale, measures, mirrored, pieces }: Omit<PrintedPlan, 'url' | 'drawing'>
): Promise<PrintPicture> {
	// Never anything but a picture: the file comes from another site.
	if (!pictureInfo(file)) throw new Error('Not a picture');
	const { default: sharp } = await import('sharp');
	const { data, info } = await sharp(file)
		.autoOrient()
		// The app shows it left to right, and the rooms and the furniture are turned already.
		.flop(mirrored)
		.resize({ width: LONG_SIDE_PX, height: LONG_SIDE_PX, fit: 'inside', withoutEnlargement: true })
		.flatten({ background: '#fff' })
		.toColourspace('srgb')
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	const { width, height } = info;
	const cover =
		drawn.length > 0
			? coverDrawn(
					{
						width,
						height,
						data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength)
					},
					drawn,
					rooms
				)
			: null;
	const drawing = new Uint8Array(width * height);
	for (let i = 0, at = 0; i < drawing.length; i++, at += 4) {
		const from = cover?.[at + 3] ? cover : data;
		drawing[i] = Math.round(0.299 * from[at] + 0.587 * from[at + 1] + 0.114 * from[at + 2]);
	}
	const ratio = width / height;
	// The scale that the app shows. The rooms are the drawing's own: the paper has its walls.
	const { drawingCm } = correctPlan(rooms, measures, scale, ratio);
	if (!drawingCm) throw new Error('Nothing gives the drawing a scale');
	const standing = pieces.map(({ piece, place }) => {
		const half = reach(piece, place.turn, drawingCm, ratio);
		return {
			x1: place.x - half.x,
			y1: place.y - half.y,
			x2: place.x + half.x,
			y2: place.y + half.y
		};
	});
	const keep = [...rooms, ...standing].map(({ x1, y1, x2, y2 }) => ({
		x1: x1 * width,
		y1: y1 * height,
		x2: x2 * width,
		y2: y2 * height
	}));
	// A balcony can be outside the landlord's picture: the paper is then larger than it.
	const { grey, size, left, top } = onPaper(drawing, { width, height }, keep);
	const part = partToPrint(
		grey,
		size,
		keep.map(({ x1, y1, x2, y2 }) => ({
			x1: x1 + left,
			y1: y1 + top,
			x2: x2 + left,
			y2: y2 + top
		}))
	);
	const tone = await toneUnder(grey, size);
	for (let i = 0; i < grey.length; i++) {
		const plain = tone[i] < LIGHT ? grey[i] : Math.min(255, (grey[i] * 255) / (tone[i] * EVEN));
		grey[i] = DARKEST + Math.round((plain * (255 - DARKEST)) / 255);
	}
	const jpeg = await sharp(grey, { raw: { ...size, channels: 1 } })
		.extract({
			left: part.x1,
			top: part.y1,
			width: part.x2 - part.x1,
			height: part.y2 - part.y1
		})
		.toColourspace('b-w')
		.jpeg({ quality: 88 })
		.toBuffer();
	return {
		jpeg: new Uint8Array(jpeg),
		part: {
			x1: (part.x1 - left) / width,
			y1: (part.y1 - top) / height,
			x2: (part.x2 - left) / width,
			y2: (part.y2 - top) / height
		},
		ratio,
		drawingCm
	};
}

/** Each plan's picture; null when one could not be had. */
export async function printPictures(
	plans: FurnishingPrint['plans'],
	fetcher: typeof fetch = fetch
): Promise<PrintPicture[] | null> {
	try {
		const pictures: PrintPicture[] = [];
		// One at a time: each takes tens of megabytes of memory.
		for (const plan of plans) {
			const file = await planPicture(plan.url, fetcher);
			if (!file) return null;
			pictures.push(await printPicture(file, plan));
		}
		return pictures;
	} catch (cause) {
		console.error('Making a floor plan ready for print failed', cause);
		return null;
	}
}
