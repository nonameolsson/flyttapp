import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import {
	COMPARE_INSTRUCTIONS,
	comparedFrom,
	comparedSchema,
	comparePrompt,
	parseCompared,
	type Compared,
	type ComparedState,
	type PlanToCompare,
	type SentPhoto
} from '#lib/plan-photos.ts';
import { mirrorBox, mirrorLine, mirrorPoint, turnCompared, turnIf } from '#lib/plan-mirror.ts';
import { MAX_ATTEMPTS, pictureInfo, seenSize } from '#lib/plan-reading.ts';
import type { Database, Json, PlanPhotoReadingRow } from '#lib/supabase/database.types.ts';
import { generateStructured } from './ai.ts';
import { isUsable, materialPhotos, MAX_BYTES } from './plan-materials.ts';
import { planPicture } from './plan-picture.ts';
import { viewingPhotoLink } from './viewing-photos.ts';

/**
 * Compares a home's floor plan with photos of it with AI (issue #403, spec 7.21), when a member
 * asks. What the ad's photos show is kept, and read once per plan and set of photos. The
 * household's own photos are sent only when a member has picked them for this question, and
 * nothing of the answer is kept on the server (spec 10).
 */

type Client = SupabaseClient<Database>;
type Options = { model?: LanguageModel; fetcher?: typeof fetch };
export type PlanHome = PlanToCompare & {
	url: string;
	/** The household has said that the drawing is the mirror image of the home. */
	mirrored: boolean;
};

export const COMPARE_TIMEOUT_MS = 90_000;
/** Thinking counts too: it works out where each photo was taken. */
const MAX_OUTPUT_TOKENS = 16_000;
/** The database has the same limit. */
const GIVEN_UP_MS = 2 * 60_000;
/** As large as the model sees a photo. */
const OWN_LONG_SIDE_PX = 1568;
const OWN_TIMEOUT_MS = 10_000;

/** A plan that has been turned is another question, as left is then right. */
export const comparedHash = (photos: string[], mirrored: boolean) =>
	createHash('md5')
		.update([...materialPhotos(photos), ...(mirrored ? ['mirrored'] : [])].join('\n'))
		.digest('hex');

export function comparedState(
	row: Pick<
		PlanPhotoReadingRow,
		'compared' | 'photos_hash' | 'failed' | 'attempts' | 'updated_at'
	> | null,
	hash: string,
	now = Date.now()
): ComparedState {
	if (!row || row.photos_hash !== hash) return { status: 'none' };
	const compared = parseCompared(row.compared);
	if (compared) return { status: 'done', compared };
	if (!row.failed && now - Date.parse(row.updated_at) < GIVEN_UP_MS) return { status: 'busy' };
	return { status: 'failed', again: row.attempts < MAX_ATTEMPTS };
}

/** Asks the model about one home; null when it could not be compared. */
export async function comparePhotos(
	home: PlanHome,
	photos: SentPhoto[],
	{ model, fetcher = fetch }: Options = {}
): Promise<{ compared: Compared; model: string } | null> {
	const turn = turnIf(home.mirrored);
	const drawn = await planPicture(home.url, fetcher);
	const picture = drawn && (await turnedPicture(drawn, home.mirrored));
	const info = picture && picture.byteLength <= MAX_BYTES ? pictureInfo(picture) : null;
	if (!picture || !info || photos.length === 0) {
		console.error('A floor plan or the photos to compare it with could not be fetched');
		return null;
	}
	// The home as it really is: the photos are not turned.
	const plan: PlanToCompare = {
		rooms: turn(home.rooms, (all) => all.map(mirrorBox)),
		windows: turn(home.windows, (all) => all.map(mirrorLine)),
		doors: turn(home.doors, (all) => all.map(mirrorPoint))
	};
	const result = await generateStructured({
		task: 'plan-photos',
		schema: comparedSchema,
		instructions: COMPARE_INSTRUCTIONS,
		prompt: comparePrompt(
			{ picture, mediaType: info.mediaType, size: seenSize(info) },
			plan,
			photos
		),
		// Which way a camera looks takes judgement, and a wrong suggestion costs trust.
		tier: 'large',
		timeoutMs: COMPARE_TIMEOUT_MS,
		maxOutputTokens: MAX_OUTPUT_TOKENS,
		model
	});
	if (!result.ok) return null;
	// Kept as the landlord's drawing has it, like everything else on a plan.
	const answer = turn<ComparedState>(
		{ status: 'done', compared: comparedFrom(result.output, plan, photos) },
		turnCompared
	);
	return answer.status === 'done' ? { compared: answer.compared, model: result.model } : null;
}

async function turnedPicture(picture: Uint8Array, mirrored: boolean): Promise<Uint8Array | null> {
	if (!mirrored) return picture;
	try {
		const { default: sharp } = await import('sharp');
		return new Uint8Array(await sharp(picture).autoOrient().flop().png().toBuffer());
	} catch (err) {
		console.error('Turning a floor plan failed', err);
		return null;
	}
}

/**
 * Compares the ad's photos with the plan unless that is done or on its way, and saves what came of
 * it. The caller has checked that the home and its plan are the member's own.
 */
export async function ensureCompared(
	admin: Client,
	home: PlanHome & { listing: string; photos: string[] },
	options: Options = {}
): Promise<ComparedState> {
	const key = { listing_id: home.listing, plan_url: home.url };
	const hash = comparedHash(home.photos, home.mirrored);
	const { data: claimed, error } = await admin.rpc('claim_plan_photos', {
		p_listing_id: home.listing,
		p_plan_url: home.url,
		p_photos_hash: hash
	});
	if (error) {
		console.error('Claiming a photo comparison failed', error.code, error.message);
		return { status: 'failed', again: false };
	}
	const saved = async () => {
		const { data } = await admin
			.from('plan_photo_reading')
			.select('compared, photos_hash, failed, attempts, updated_at')
			.match(key)
			.maybeSingle();
		return comparedState(data, hash);
	};
	if (!claimed) return saved();

	const usable = await Promise.all(
		materialPhotos(home.photos).map(async (photo): Promise<SentPhoto | null> =>
			(await isUsable(photo, options.fetcher ?? fetch))
				? { key: photo, data: new URL(photo) }
				: null
		)
	);
	const made = await comparePhotos(
		home,
		usable.filter((photo) => photo !== null),
		options
	);
	const { error: saveError } = await admin
		.from('plan_photo_reading')
		.update(
			made ? { compared: made.compared as unknown as Json, model: made.model } : { failed: true }
		)
		// Not over an answer about newer photos.
		.match({ ...key, photos_hash: hash });
	if (saveError) console.error('Saving a photo comparison failed', saveError.message);
	return made ? { status: 'done', compared: made.compared } : saved();
}

/**
 * The household's own photos as they are sent: read as the member, no larger than the model sees
 * them, and as files, so that no link to them leaves the app. Null when one could not be read.
 */
export async function ownPhotos(
	supabase: Client,
	listing: string,
	ids: string[],
	fetcher: typeof fetch = fetch
): Promise<SentPhoto[] | null> {
	const { default: sharp } = await import('sharp');
	const photos = await Promise.all(
		ids.map(async (id): Promise<SentPhoto | null> => {
			try {
				const link = await viewingPhotoLink(supabase, listing, id, 'full');
				if (!link) return null;
				const response = await fetcher(link, { signal: AbortSignal.timeout(OWN_TIMEOUT_MS) });
				if (!response.ok) return null;
				const small = await sharp(new Uint8Array(await response.arrayBuffer()))
					.autoOrient()
					.resize({
						width: OWN_LONG_SIDE_PX,
						height: OWN_LONG_SIDE_PX,
						fit: 'inside',
						withoutEnlargement: true
					})
					.jpeg({ quality: 85 })
					.toBuffer();
				return { key: id, data: new Uint8Array(small) };
			} catch (err) {
				console.error('Reading a photo to compare failed', err);
				return null;
			}
		})
	);
	return photos.every((photo) => photo !== null) ? photos : null;
}
