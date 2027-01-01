import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import type { Room } from '#lib/furniture.ts';
import {
	MATERIALS_INSTRUCTIONS,
	materialsFrom,
	materialsPrompt,
	materialsSchema,
	MAX_MATERIAL_PHOTOS,
	parseMaterials,
	type Materials,
	type MaterialsState
} from '#lib/plan-materials.ts';
import { MAX_ATTEMPTS, pictureInfo, seenSize } from '#lib/plan-reading.ts';
import type { Database, Json, PlanMaterialsReadingRow } from '#lib/supabase/database.types.ts';
import { generateStructured } from './ai.ts';
import { planPicture } from './plan-picture.ts';
import { USER_AGENT } from './sources/types.ts';

/**
 * Reads what a home's floors, walls and kitchen look like off the ad's photos with AI
 * (spec 7.21), once per plan and set of photos, when a member first opens the 3D view.
 * Only the drawing, the rooms on it and the ad's own photos are sent (spec 10), never the
 * household's. Without AI, or when it fails, the view keeps its plain colours.
 *
 * Apart from the condition rating, which sees four photos of every home, by the small
 * model and before anyone has asked for a floor plan.
 */

type Admin = SupabaseClient<Database>;
type Options = { model?: LanguageModel; fetcher?: typeof fetch };

export const MATERIALS_TIMEOUT_MS = 60_000;
/** The API takes pictures of up to 10 MB in base64, a third larger than the file. */
export const MAX_BYTES = 7_400_000;
/** Thinking counts too. */
const MAX_OUTPUT_TOKENS = 12_000;
const PHOTO_CHECK_MS = 3_000;
/** The database has the same limit. */
const GIVEN_UP_MS = 2 * 60_000;

/** The photos that a reading is made from, first in the ad first. */
export const materialPhotos = (photos: string[]) =>
	photos.filter((url) => URL.canParse(url)).slice(0, MAX_MATERIAL_PHOTOS);
export const photosHash = (photos: string[]) =>
	createHash('md5').update(materialPhotos(photos).join('\n')).digest('hex');

export function materialsState(
	row: Pick<
		PlanMaterialsReadingRow,
		'materials' | 'photos_hash' | 'failed' | 'attempts' | 'updated_at'
	> | null,
	hash: string,
	now = Date.now()
): MaterialsState {
	// The ad has other photos now, so it is read again.
	if (!row || row.photos_hash !== hash) return { status: 'none' };
	const materials = parseMaterials(row.materials);
	if (materials) return { status: 'done', materials };
	if (!row.failed && now - Date.parse(row.updated_at) < GIVEN_UP_MS) return { status: 'busy' };
	return { status: 'failed', again: row.attempts < MAX_ATTEMPTS };
}

/** One photo that the API cannot take fails the whole question, so those known to be bad are left out. */
export async function isUsable(url: string, fetcher: typeof fetch): Promise<boolean> {
	try {
		const response = await fetcher(url, {
			method: 'HEAD',
			headers: { 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout(PHOTO_CHECK_MS)
		});
		if (response.status === 404 || response.status === 410) return false;
		return !(response.ok && Number(response.headers.get('content-length')) > MAX_BYTES);
	} catch {
		// Hosts that do not say are asked by the API itself.
		return true;
	}
}

/** Asks the model about one home; null when it could not be read. */
export async function readMaterials(
	{ url, rooms, photos }: { url: string; rooms: Room[]; photos: string[] },
	{ model, fetcher = fetch }: Options = {}
): Promise<{ materials: Materials; model: string } | null> {
	const [picture, usable] = await Promise.all([
		planPicture(url, fetcher),
		Promise.all(
			materialPhotos(photos).map(async (photo) => ((await isUsable(photo, fetcher)) ? photo : null))
		)
	]);
	const sent = usable.filter((photo) => photo !== null);
	const info = picture && picture.byteLength <= MAX_BYTES ? pictureInfo(picture) : null;
	if (!picture || !info || sent.length === 0) {
		console.error('A floor plan or its photos could not be fetched');
		return null;
	}
	const size = seenSize(info);
	const result = await generateStructured({
		task: 'plan-materials',
		schema: materialsSchema,
		instructions: MATERIALS_INSTRUCTIONS,
		prompt: materialsPrompt({ picture, mediaType: info.mediaType, size }, rooms, sent),
		// It places photos in rooms and measures the worktops on the drawing.
		tier: 'medium',
		timeoutMs: MATERIALS_TIMEOUT_MS,
		maxOutputTokens: MAX_OUTPUT_TOKENS,
		model
	});
	return result.ok
		? { materials: materialsFrom(result.output, rooms, size), model: result.model }
		: null;
}

/**
 * Reads a home's materials unless that is done or on its way, and saves what came of it.
 * The caller has checked that the home, its plan and its rooms are the member's own.
 */
export async function ensureMaterials(
	admin: Admin,
	home: { listing: string; url: string; rooms: Room[]; photos: string[] },
	options: Options = {}
): Promise<MaterialsState> {
	const key = { listing_id: home.listing, plan_url: home.url };
	const hash = photosHash(home.photos);
	const { data: claimed, error } = await admin.rpc('claim_plan_materials', {
		p_listing_id: home.listing,
		p_plan_url: home.url,
		p_photos_hash: hash
	});
	if (error) {
		console.error('Claiming materials failed', error.code, error.message);
		return { status: 'failed', again: false };
	}
	const saved = async () => {
		const { data } = await admin
			.from('plan_materials_reading')
			.select('materials, photos_hash, failed, attempts, updated_at')
			.match(key)
			.maybeSingle();
		return materialsState(data, hash);
	};
	if (!claimed) return saved();

	const made = await readMaterials(home, options);
	const { error: saveError } = await admin
		.from('plan_materials_reading')
		.update(
			made ? { materials: made.materials as unknown as Json, model: made.model } : { failed: true }
		)
		// Not over an answer about newer photos.
		.match({ ...key, photos_hash: hash });
	if (saveError) console.error('Saving materials failed', saveError.message);
	return made ? { status: 'done', materials: made.materials } : saved();
}
