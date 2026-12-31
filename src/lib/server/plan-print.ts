import type { SupabaseClient } from '@supabase/supabase-js';
import { drawingWidthCm, parseRooms, reach, type Room } from '#lib/furniture.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { listingName } from '#lib/listings/labels.ts';
import { coverDrawn } from '#lib/plan-clear.ts';
import {
	partToPrint,
	furnishingState,
	numberFurniture,
	type FurnishingPrint,
	type FurnishingState,
	type PlanToPrint,
	type PrintedPlan
} from '#lib/plan-print.ts';
import { pictureInfo, savedReading } from '#lib/plan-reading.ts';
import type { Database, Json } from '#lib/supabase/database.types.ts';
import { planPicture } from './plan-picture.ts';

/**
 * What the furniture plan on paper is made from (spec 7.21, 7.19): the home's
 * measured drawings, where the furniture stands and each drawing in black and
 * white. Nothing of it is stored. Row-level security limits every query to the
 * household, so another's home is not found.
 */

type Client = SupabaseClient<Database>;

/** A drawing's rooms: the members' own, else as AI read them. */
function roomsOf(
	url: string,
	own: { plan_url: string; rooms: Json }[],
	readings: { plan_url: string; reading: Json | null }[]
): Room[] {
	const of = <T extends { plan_url: string }>(rows: T[]) =>
		rows.find((row) => row.plan_url === url);
	return parseRooms(of(own)?.rooms) ?? savedReading(of(readings)?.reading)?.rooms ?? [];
}

/**
 * Whether there is a furniture plan to print, and rooms to make door signs for,
 * for the moving plan. Only logged when it cannot be told.
 */
export async function loadFurnishingState(
	supabase: Client,
	listing: string,
	sources: { floor_plans: Json | null }[]
): Promise<{ state: FurnishingState; signs: boolean }> {
	const none = { state: 'none' as const, signs: false };
	const plans = floorPlansOf(listing, sources);
	if (plans.length === 0) return none;
	const [scales, places, rooms, readings] = await Promise.all([
		supabase.from('plan_scale').select('plan_url').eq('listing_id', listing),
		supabase.from('furniture_place').select('plan_url').eq('listing_id', listing),
		supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', listing),
		supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', listing)
	]);
	if (scales.error || places.error || rooms.error || readings.error) {
		const failed = scales.error ?? places.error ?? rooms.error ?? readings.error;
		console.error('Loading whether furniture is placed failed', failed?.message);
		return none;
	}
	const printed = plans.filter(({ url }) =>
		[scales.data, places.data].every((rows) => rows.some((row) => row.plan_url === url))
	);
	return {
		state: furnishingState(plans, scales.data, places.data),
		signs: printed.some(({ url }) => roomsOf(url, rooms.data, readings.data).length > 0)
	};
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
	const [listing, furniture, scales, places, rooms, readings, cleared] = await Promise.all([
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
		supabase.from('plan_scale').select('plan_url, ax, ay, bx, by, length_cm').eq('listing_id', id),
		supabase
			.from('furniture_place')
			.select('plan_url, furniture_id, x, y, turn')
			.eq('listing_id', id),
		supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', id),
		supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', id),
		supabase.from('plan_cleared').select('plan_url, pieces').eq('listing_id', id)
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') return null;
	// A list without its rooms, or with furniture left out, is worse than none.
	const failed = [listing, furniture, scales, places, rooms, readings, cleared].find(
		({ error }) => error
	)?.error;
	if (failed) {
		console.error('Loading a furniture plan to print failed', failed.message);
		return 'failed';
	}
	if (!listing.data) return null;

	const measured = floorPlansOf(id, listing.data.listing_source).flatMap(
		({ url }): PlanToPrint[] => {
			const scale = scales.data?.find((row) => row.plan_url === url);
			if (!scale) return [];
			const reading = savedReading(readings.data?.find((row) => row.plan_url === url)?.reading);
			return [
				{
					url,
					scale,
					rooms: roomsOf(url, rooms.data ?? [], readings.data ?? []),
					drawn:
						parseRooms(cleared.data?.find((row) => row.plan_url === url)?.pieces) ??
						reading?.furniture ??
						[],
					places: new Map(
						(places.data ?? [])
							.filter((place) => place.plan_url === url)
							.map(({ furniture_id, x, y, turn }) => [furniture_id, { x, y, turn }])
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

/**
 * A picture without its colours and without the furniture drawn on it. It is
 * turned as its camera says, as a browser does, since every place on it is a
 * share of what the member sees.
 */
export async function printPicture(
	file: Uint8Array,
	{ drawn, rooms, scale, pieces }: Omit<PrintedPlan, 'url'>
): Promise<PrintPicture> {
	// Never anything but a picture: the file comes from another site.
	if (!pictureInfo(file)) throw new Error('Not a picture');
	const { default: sharp } = await import('sharp');
	const { data, info } = await sharp(file)
		.autoOrient()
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
	const grey = new Uint8Array(width * height);
	for (let i = 0, at = 0; i < grey.length; i++, at += 4) {
		const from = cover?.[at + 3] ? cover : data;
		grey[i] = Math.round(0.299 * from[at] + 0.587 * from[at + 1] + 0.114 * from[at + 2]);
	}
	const ratio = width / height;
	const drawingCm = drawingWidthCm(scale, ratio);
	if (!drawingCm) throw new Error('The line is too short for a scale');
	const standing = pieces.map(({ piece, place }) => {
		const half = reach(piece, place.turn, drawingCm, ratio);
		return {
			x1: place.x - half.x,
			y1: place.y - half.y,
			x2: place.x + half.x,
			y2: place.y + half.y
		};
	});
	const part = partToPrint(
		grey,
		{ width, height },
		[...rooms, ...standing].map(({ x1, y1, x2, y2 }) => ({
			x1: x1 * width,
			y1: y1 * height,
			x2: x2 * width,
			y2: y2 * height
		}))
	);
	for (let i = 0; i < grey.length; i++)
		grey[i] = DARKEST + Math.round((grey[i] * (255 - DARKEST)) / 255);
	const jpeg = await sharp(grey, { raw: { width, height, channels: 1 } })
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
			x1: part.x1 / width,
			y1: part.y1 / height,
			x2: part.x2 / width,
			y2: part.y2 / height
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
