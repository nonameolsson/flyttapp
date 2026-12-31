import { fail, redirect } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { LISTING_FORM_FIELDS, parseListingForm } from '#lib/listings/form.ts';
import {
	CLEARED_FIELD,
	contractAssumed,
	CURRENT_PREFIX,
	duplicateConfirmed,
	mergePasteValues,
	duplicateUrlCandidates,
	formSourceId,
	PASTE_MAX_LENGTH,
	pasteFormValues,
	sharedListing,
	withPendingLink,
	worthReading
} from '#lib/listings/paste.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { readPastedListing } from '#lib/server/listing-paste.ts';
import { readSignPhoto } from '#lib/server/listing-sign.ts';
import type { Actions, PageServerLoad } from './$types';

/** Form values as strings, so the form can be shown again as typed. */
function formValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

/** The entry form's own fields, when the page sent them along: kept, not overwritten. */
function currentValues(form: FormData): Record<string, string> {
	const current: Record<string, string> = {};
	for (const field of LISTING_FORM_FIELDS) {
		current[field] = formText(form, `${CURRENT_PREFIX}${field}`);
	}
	return current;
}

/** The fields the member emptied, which a reading leaves empty. */
function clearedFields(form: FormData): string[] {
	return form.getAll(CLEARED_FIELD).filter((name) => typeof name === 'string');
}

/** A listing the household already has with the same link, for the warning. */
// `url` is the link that was checked; Save anyway confirms that link only.
export type DuplicateListing = { id: string; name: string | null; url: string };

async function findDuplicate(
	supabase: App.Locals['supabase'],
	url: string | null | undefined
): Promise<DuplicateListing | null> {
	if (!url) return null;
	const candidates = duplicateUrlCandidates(url);
	if (candidates.length === 0) return null;
	// RLS keeps this to the household's own sources.
	const { data: source, error } = await supabase
		.from('listing_source')
		.select('listing_id')
		.in('url', candidates)
		.limit(1)
		.maybeSingle();
	if (error) {
		// The warning is a help, not a guard: without it the form still works.
		console.error('Looking for a listing with the same link failed', error);
		return null;
	}
	if (!source) return null;
	const { data: listing } = await supabase
		.from('listing')
		.select('title, address')
		.eq('id', source.listing_id)
		.maybeSingle();
	return { id: source.listing_id, name: listing?.address ?? listing?.title ?? null, url };
}

/** Whether pasted text is read by AI: a key is set and admins have not switched AI off. */
async function aiReads(supabase: App.Locals['supabase']): Promise<boolean> {
	return aiEnabled() && (await aiSwitchedOn(supabase));
}

/** The household's search area names, so a post naming one fills in its area. */
async function areaNames(supabase: App.Locals['supabase']): Promise<string[]> {
	const { data, error } = await supabase.from('search_area').select('name');
	if (error) console.error('Reading search areas for a paste failed', error);
	return (data ?? []).map((row) => row.name);
}

const UNIQUE_VIOLATION = '23505';

/** The listing a form with this token already saved, if any. */
async function listingSavedBy(
	supabase: App.Locals['supabase'],
	sourceId: string
): Promise<string | null> {
	const { data, error } = await supabase
		.from('listing_source')
		.select('listing_id')
		.eq('external_id', sourceId)
		.limit(1)
		.maybeSingle();
	if (error) console.error('Looking up a saved form failed', error);
	return data?.listing_id ?? null;
}

/** Something shared to the app (share target or bookmarklet) fills in the form. */
export const load: PageServerLoad = async ({ url, locals }) => {
	// One token per form: saving it twice adds one listing (see the save action).
	const token = crypto.randomUUID();
	const shared = sharedListing(url.searchParams);
	const [ai, areas] = await Promise.all([aiReads(locals.supabase), areaNames(locals.supabase)]);
	const userId = locals.user!.id;
	// One of the household's own areas, as the example in the town field.
	const exampleArea = areas[0] ?? null;
	if (!shared) return { token, ai, userId, exampleArea, shared: null };
	const values = pasteFormValues(shared.pasted, shared.url, new Date(), areas);
	const duplicate = await findDuplicate(locals.supabase, values.url);
	// The rules fill the form at once; the page then has the AI read the text.
	const linkOnly = !worthReading(shared.pasted);
	const readWithAi = ai && !linkOnly;
	return {
		token,
		ai,
		userId,
		exampleArea,
		shared: {
			pasted: shared.pasted,
			url: shared.url,
			values,
			duplicate,
			readWithAi,
			linkOnly,
			contractAssumed: contractAssumed(values, shared.pasted)
		}
	};
};

export const actions: Actions = {
	/** Reads a pasted post (for example from Facebook) and fills in the form. */
	parse: async ({ request, locals }) => {
		const form = await request.formData();
		const text = formText(form, 'pasted');
		if (text === '') return fail(400, { pasteEmpty: true });
		// Only a link came the first time: it belongs to the text that follows.
		const pasted = withPendingLink(text, formText(form, 'pending_url'));

		const current = currentValues(form);
		// The link it was shared with wins over others in the text, as long as
		// the box still holds that share and not another post.
		const sharedUrl = formText(form, 'shared_url');
		const url = sharedUrl !== '' && pasted.includes(sharedUrl) ? sharedUrl : null;
		const [areas, useAi] = await Promise.all([
			areaNames(locals.supabase),
			aiReads(locals.supabase)
		]);
		const read = await readPastedListing({ pasted, url, areas, useAi });
		const values = mergePasteValues(current, read.values, clearedFields(form));
		const duplicate = await findDuplicate(locals.supabase, values.url);
		// The pasted text goes back too, so the box keeps it for a second look.
		return {
			parsed: true,
			by: read.by,
			linkOnly: !worthReading(pasted),
			// The member's own choice of contract is not an assumption.
			contractAssumed: read.contractAssumed && ['', 'unknown'].includes(current.contract_type),
			values,
			duplicate,
			pasted: pasted.slice(0, PASTE_MAX_LENGTH)
		};
	},

	/**
	 * Reads a photo of a rental note, shrunk by the page, and fills in the form
	 * (issue #195). The photo goes to the AI and is not kept.
	 */
	photo: async ({ request, locals }) => {
		const form = await request.formData();
		const photo = form.get('photo');
		if (!(photo instanceof File)) return fail(400, { photoProblem: 'invalid' as const });
		const [bytes, areas, useAi] = await Promise.all([
			photo.arrayBuffer(),
			areaNames(locals.supabase),
			aiReads(locals.supabase)
		]);
		// Switched off since the page was opened: nothing else can read a photo.
		if (!useAi) return fail(503, { photoProblem: 'failed' as const });
		const read = await readSignPhoto({ photo: new Uint8Array(bytes), areas });
		if (!read.ok) return fail(422, { photoProblem: read.problem });

		const values = mergePasteValues(currentValues(form), read.values, clearedFields(form));
		return {
			parsed: true,
			by: 'photo' as const,
			linkOnly: false,
			contractAssumed: false,
			values,
			duplicate: await findDuplicate(locals.supabase, values.url),
			// The text on the note, to check and correct beside the form.
			pasted: read.text
		};
	},

	save: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseListingForm(form);
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: formValues(form) });

		const { listing, source, url } = parsed.value;
		// This form was saved already (a second tap, a resent request): open
		// what the first one saved instead of adding the home again.
		const sourceId = formSourceId(formText(form, 'token'));
		const saved = sourceId ? await listingSavedBy(locals.supabase, sourceId) : null;
		if (saved) redirect(303, `/listings/${saved}`);

		// The same link saved twice makes two listings of one home; ask first.
		if (!duplicateConfirmed(formText(form, 'confirm_duplicate'), url)) {
			const duplicate = await findDuplicate(locals.supabase, url);
			if (duplicate) return fail(409, { duplicate, values: formValues(form) });
		}
		const { data: created, error: insertError } = await locals.supabase
			.from('listing')
			.insert({ ...listing, created_by: locals.user!.id })
			.select('id')
			.single();
		if (insertError || !created) {
			console.error('Adding listing failed', insertError);
			return fail(500, { saveFailed: true, values: formValues(form) });
		}

		const { error: sourceError } = await locals.supabase
			.from('listing_source')
			.insert({ listing_id: created.id, source, url, ...(sourceId && { external_id: sourceId }) });
		if (sourceError?.code === UNIQUE_VIOLATION && sourceId) {
			// The same form, sent twice at once: the other request saved it first.
			await locals.supabase.from('listing').delete().eq('id', created.id);
			const first = await listingSavedBy(locals.supabase, sourceId);
			if (first) redirect(303, `/listings/${first}`);
		}
		if (sourceError) {
			console.error('Adding listing source failed', sourceError);
			// Without a source the listing would not show where it came from; undo it.
			await locals.supabase.from('listing').delete().eq('id', created.id);
			return fail(500, { saveFailed: true, values: formValues(form) });
		}

		redirect(303, `/listings/${created.id}`);
	}
};
