import { error, fail, redirect } from '@sveltejs/kit';
import { landlordNoteFor, offerRulesFor } from '#lib/landlord-notes.ts';
import { detectDeposit, detectIncluded, incomeRatio, incomeStanding } from '#lib/costs.ts';
import { loadMoney, saveCosts } from '#lib/server/money.ts';
import { loadListingTravel } from '#lib/server/places.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { loadEstimates } from '#lib/server/furniture-estimate.ts';
import { queuesFor } from '#lib/listings/queue-apply.ts';
import {
	currentStatus,
	isDay,
	isSameStatus,
	parseNoteForm,
	parseStatusForm,
	queuePlaceUsed
} from '#lib/listings/status.ts';
import { formText } from '#lib/form.ts';
import { parseChoiceForm, parseSentForm, sentNote, shouldMarkApplied } from '#lib/messages.ts';
import { presetOptions, RENEWED_LINK_DAYS } from '#lib/finance/finance.ts';
import { parseDraftForm } from '#lib/listings/draft.ts';
import { draftApplication } from '#lib/server/application-draft.ts';
import { parseRatingForm, splitRatings } from '#lib/ratings.ts';
import { WARM_HEADER } from '#lib/instant/kept-pages.ts';
import { checkedForSigns, type AiSign } from '#lib/listings/ai-signs.ts';
import { conditionIn } from '#lib/listings/condition.ts';
import { summaryIn, type ShownSummary } from '#lib/listings/summary.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { namesOf, planSlip, SLIP_TASK_COLUMNS } from '#lib/server/move-plan.ts';
import { todayIn } from '#lib/queues.ts';
import { rentComparison } from '#lib/rent-comparison.ts';
import { listingSigns } from '#lib/listings/warning-signs.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { conditionFor } from '#lib/server/listing-condition.ts';
import { readImpression } from '#lib/server/impression.ts';
import { documentStates, readReply, replyAvailable } from '#lib/server/landlord-reply.ts';
import { saveNote, saveStatus } from '#lib/server/listing-changes.ts';
import { loadViewingRows, viewingFlags } from '#lib/server/viewing.ts';
import { loadViewingPhotos } from '#lib/server/viewing-photos.ts';
import { CLOSES_AFTER_MS, isViewingTime, viewingFindings } from '#lib/viewing.ts';
import { ensureListingSummary, textHash } from '#lib/server/listing-summary.ts';
import { loadSurroundings } from '#lib/server/surroundings.ts';
import { tellOtherMember } from '#lib/server/status-notices.ts';
import { parseSigningForm, viewingUsed } from '#lib/listings/signing.ts';
import { detectFacing, isFacing } from '#lib/sun.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { ListingRedFlag } from '#lib/supabase/database.types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url, request }) => {
	// Fetched ahead of a tap (src/lib/instant/): nobody is reading yet, so
	// nothing that costs a call elsewhere is made.
	const make = !request.headers.has(WARM_HEADER);
	const [
		listingResult,
		preferencesResult,
		membersResult,
		templatesResult,
		linksResult,
		money,
		queuesResult,
		ratingsResult,
		householdResult,
		aiAvailable,
		viewingRows,
		viewingPhotos,
		movePlanResult,
		inspectionResult,
		comparisonResult,
		similarResult,
		signingResult,
		furniture
	] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				`*, listing_source (source, url, posted_at, removed_at, floor_plans:raw_payload->floorPlans), listing_image (url, position),
				listing_status (id, status, viewing_at, answer_by, changed_by, changed_at, queue_place_of, queue_place_both),
				listing_note (id, author_id, body, created_at),
				listing_hidden (hidden_by, hidden_at),
				listing_summary (text_hash, summary_sv, summary_en, red_flags, warning_signs, model),
				listing_condition (text_hash, level, reason_sv, reason_en, phrases, photos),
				listing_change (id, field, old_value, new_value, changed_at),
				scam_flag (id, sign, reason, created_by, created_at)`
			)
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
		// RLS returns the user and the other household member.
		locals.supabase.from('profile').select('id, display_name, email').order('created_at'),
		// Application messages (spec 7.6): the household's templates and its
		// active links to the landlord summary.
		locals.supabase
			.from('message_template')
			.select('id, name, body_sv, body_en')
			.order('created_at'),
		locals.supabase
			.from('share_link')
			.select('id, token, label, language, created_at, expires_at')
			.is('revoked_at', null)
			.gt('expires_at', new Date().toISOString())
			.order('created_at', { ascending: false }),
		// Cost estimates and the combined income (spec 7.2, 7.5).
		loadMoney(locals.supabase),
		// The household's queues (spec 7.14), matched to the listing's sources
		// below.
		locals.supabase
			.from('housing_queue')
			.select('id, user_id, landlord_id, name, joined_on, last_renewed_on, renew_every_months')
			.order('joined_on'),
		// Ratings after a viewing (spec 7.15): the database leaves out the
		// other member's values until this member has rated.
		locals.supabase.rpc('listing_ratings', { p_listings: [params.id] }),
		// The AI draft (issue #22) starts from the household's saved summary fields.
		locals.supabase.from('household').select('summary_fields, summary_language').maybeSingle(),
		aiEnabled() ? aiSwitchedOn(locals.supabase) : Promise.resolve(false),
		// The checklist from the viewing (spec 7.15), shown where the home is
		// rated. A failed read only hides it.
		loadViewingRows(locals.supabase, params.id),
		loadViewingPhotos(locals.supabase, params.id),
		// The moving plan (spec 7.19): how far it has come and what is next.
		locals.supabase
			.from('move_plan')
			.select(`id, move_in_on, move_task (${SLIP_TASK_COLUMNS})`)
			.eq('listing_id', params.id)
			.maybeSingle(),
		// The move-in inspection (spec 7.19), which outlives its plan. A failed
		// read only hides the link.
		locals.supabase
			.from('move_in_inspection')
			.select('inspected_on')
			.eq('listing_id', params.id)
			.maybeSingle(),
		// The rent beside that of similar homes (spec 7.2), and which of the
		// household's own homes are like it.
		locals.supabase.rpc('rent_comparison', { p_listing: params.id }),
		locals.supabase.rpc('similar_listings', { p_listing: params.id }),
		// The check before the household pays or signs (spec 7.3).
		locals.supabase
			.from('signing_check')
			.select('step, done, updated_by, updated_at')
			.eq('listing_id', params.id),
		// Whether the household's furniture seems to have room (spec 7.21).
		loadEstimates(locals.supabase, params.id)
	]);

	if (listingResult.error) {
		// An invalid id is not a server error.
		if (listingResult.error.code === '22P02') error(404, 'Not found');
		console.error('Loading listing failed', listingResult.error);
		error(500, 'Listing could not be loaded');
	}
	if (!listingResult.data) error(404, 'Not found');
	if (!preferencesResult.data) error(500, 'Preferences missing');
	// Without templates or links the message still works from the built-in text.
	if (templatesResult.error || linksResult.error) {
		console.error(
			'Loading message templates or links failed',
			templatesResult.error?.message ?? linksResult.error?.message
		);
	}

	const {
		listing_source,
		listing_image,
		listing_status,
		listing_note,
		listing_hidden,
		listing_summary,
		listing_condition,
		listing_change,
		scam_flag,
		...listing
	} = listingResult.data;
	// A rating error only hides the rating card's values.
	if (ratingsResult.error) console.error('Loading ratings failed', ratingsResult.error.message);
	// A plan error only hides the link to it.
	if (movePlanResult.error)
		console.error('Loading the moving plan failed', movePlanResult.error.message);
	// A comparison error is said in its row; without the similar homes the
	// comparison still stands.
	if (comparisonResult.error || similarResult.error)
		console.error(
			'Comparing the rent failed',
			comparisonResult.error?.message ?? similarResult.error?.message
		);
	// Said in the check's own row: unticked steps would claim nothing was done.
	if (signingResult.error)
		console.error('Loading the check before signing failed', signingResult.error.message);
	// A queue error only hides the "in the queue since" line.
	if (queuesResult.error) console.error('Loading queues failed', queuesResult.error.message);
	const comparison = rentComparison(
		listing,
		comparisonResult.data?.[0],
		Boolean(comparisonResult.error)
	);
	const sourceIds = new Set<string>(listing_source.map((s) => s.source));
	const queues = queuesFor(queuesResult.data ?? [], listing_source);
	// Travel times for the commute factor (spec 6, 7.8).
	const travelNow = await loadListingTravel(locals.supabase, listing, { compute: false });
	const history = [...listing_status].sort((a, b) => b.changed_at.localeCompare(a.changed_at));
	const status = currentStatus(history);
	const surroundings = loadSurroundings(locals.supabase, listing, { compute: make });
	if (!make) {
		// Without its summary or surroundings the page would say it has none until
		// the check is done. Better not kept: the tap then shows them being made.
		const summaryMissing =
			aiAvailable &&
			Boolean(listing.description?.trim()) &&
			listing_summary?.text_hash !== textHash(listing.title, listing.description);
		if (summaryMissing) void surroundings.catch(() => {});
		const ready =
			!summaryMissing &&
			(await surroundings.then(
				() => true,
				() => false
			));
		if (!ready) error(409, 'Not made yet');
	}
	const floorPlans = floorPlansOf(listing.id, listing_source);
	return {
		/** Which furniture seems to have no room, or why there is no answer; null without furniture. */
		furnitureRoom: furniture.estimate(listing.id, floorPlans, aiAvailable),
		furnitureFailed: furniture.failed,
		/** Whether the household has saved furniture: without any, the page tells of the estimate. */
		hasFurniture: furniture.saved,
		listing: {
			...listing,
			condition: conditionFor(listing_condition, listing.title, listing.description),
			sources: listing_source,
			floorPlans,
			included: detectIncluded(`${listing.title ?? ''}\n${listing.description ?? ''}`),
			deposit: detectDeposit(`${listing.title ?? ''}\n${listing.description ?? ''}`),
			images: [...listing_image].sort((a, b) => a.position - b.position).map((i) => i.url)
		},
		rentComparison: comparison,
		// Warning signs (spec 7.9), worked out now so a changed ad keeps no old one.
		warnings: {
			signs: listingSigns({
				title: listing.title,
				description: listing.description,
				sources: [...sourceIds],
				lowRent:
					comparison?.state === 'compared' && comparison.unusuallyLow ? listing.rent_sek : null,
				ai:
					listing_summary?.text_hash === textHash(listing.title, listing.description)
						? listing_summary.warning_signs
						: null
			}),
			// Whether signs from a summary made while the page is open count too.
			checked: checkedForSigns([...sourceIds]),
			// The household's flag and the signs it has looked into.
			rows: [...scam_flag].sort((a, b) => a.created_at.localeCompare(b.created_at))
		},
		similarHomes: similarResult.data ?? [],
		status,
		history,
		// What the source changed since the app found it (spec 7.2), newest first.
		changes: [...listing_change].sort((a, b) => b.changed_at.localeCompare(a.changed_at)),
		ratings: splitRatings(ratingsResult.data ?? []),
		// Decided here, so the page renders the same on the server and in the browser.
		viewingPassed: Boolean(status?.viewing_at && new Date(status.viewing_at) < new Date()),
		viewingNow: Boolean(
			status?.status === 'viewing_booked' &&
			status.viewing_at &&
			isViewingTime(status.viewing_at, Date.now())
		),
		// Before the viewing: the page to prepare it on, one tap from the key tag.
		viewingAhead: Boolean(
			status?.status === 'viewing_booked' &&
			(!status.viewing_at || Date.parse(status.viewing_at) + CLOSES_AFTER_MS > Date.now())
		),
		viewingPhotos: viewingPhotos ?? [],
		// The ticks of the check before signing (spec 7.3); null when not read.
		signing: signingResult.data,
		// Whether to suggest that the home has been seen.
		viewingUsed: viewingUsed(viewingRows ?? [], viewingPhotos?.length ?? 0),
		viewingFindings: viewingFindings(
			viewingRows ?? [],
			viewingFlags(listing, listing_summary, getLocale())
		),
		notes: [...listing_note].sort((a, b) => a.created_at.localeCompare(b.created_at)),
		hidden: listing_hidden,
		members: Object.fromEntries(
			(membersResult.data ?? []).map((p) => [p.id, p.display_name || p.email])
		),
		preferences: preferencesResult.data,
		costs: money.costs,
		// Never the income itself, only how many times the rent it is (spec 7.5).
		incomeRatio: incomeRatio(money.income, listing.rent_sek),
		incomeStanding: incomeStanding(
			money,
			(membersResult.data ?? []).map((p) => p.id),
			locals.user!.id
		),
		// Not which, only that there is something to ask the landlord about.
		hasPets: money.hasPets,
		// Only this home's note, in the reader's language (spec 7.5).
		landlordNote: landlordNoteFor([...sourceIds], getLocale()),
		// What saying no to an offer can cost, and what signing does (spec 7.3).
		offerRules: offerRulesFor([...sourceIds], getLocale()),
		userId: locals.user!.id,
		memberNames: (membersResult.data ?? []).map((p) => p.display_name),
		templates: templatesResult.data ?? [],
		links: (linksResult.data ?? []).map(({ token, ...link }) => ({
			...link,
			url: new URL(`/s/${token}`, url.origin).href
		})),
		queues,
		inspected: Boolean(inspectionResult.data),
		movePlan: movePlanResult.data && {
			...planSlip(movePlanResult.data, listing, {
				today: todayIn(preferencesResult.data.time_zone),
				language: getLocale(),
				reader: { me: locals.user!.id, names: namesOf(membersResult.data ?? []) }
			}),
			askSearch: false
		},
		// Reading a landlord's reply (issue #159) needs AI; without it the field is hidden.
		// Also whether what a member says after a viewing can be tidied (issue #196).
		replyAvailable: aiAvailable,
		draft: {
			available: aiAvailable,
			options: presetOptions(
				householdResult.data ?? { summary_fields: null, summary_language: null },
				'sv'
			)
		},
		// Streamed: missing travel times are computed first, which can take a moment (spec 7.8).
		travel: make
			? loadListingTravel(locals.supabase, listing, { known: travelNow.rows })
			: Promise.resolve(travelNow),
		// What is known already, for the score and the line on the key tag.
		travelNow: travelNow.rows,
		// The way the balcony faces when the listing says so; the member's own pick wins.
		facingInText: detectFacing(`${listing.title ?? ''}\n${listing.description ?? ''}`),
		// Streamed: what is around the home (spec 7.18), looked up now if it is missing.
		surroundings,
		// Why the AI rated the condition as it did (issue #18), for the breakdown.
		conditionReason:
			listing_condition?.text_hash === textHash(listing.title, listing.description)
				? conditionIn(listing_condition, getLocale())
				: null,
		// The AI summary (issue #55): the saved one, or streamed while it is made.
		summary: listingSummary(
			locals.supabase,
			listing,
			listing_summary,
			checkedForSigns(listing_source.map((s) => s.source)),
			getLocale()
		)
	};
};

export const actions: Actions = {
	/** The household's estimates, adjusted beside the costs; they apply to every home (spec 7.2, 7.5). */
	costs: async ({ request, locals }) =>
		saveCosts(locals.supabase, locals.user!.id, await request.formData()),

	status: async ({ request, locals, params, url }) => {
		const [{ data: preferences }, { data: history }] = await Promise.all([
			locals.supabase
				.from('user_preferences')
				.select('time_zone')
				.eq('user_id', locals.user!.id)
				.single(),
			locals.supabase
				.from('listing_status')
				.select('status, viewing_at, answer_by, changed_at')
				.eq('listing_id', params.id)
		]);
		const change = parseStatusForm(
			await request.formData(),
			preferences?.time_zone ?? 'Europe/Stockholm'
		);
		if (!change) return fail(400, { statusError: true });
		// Picking what is already set adds no line to the history.
		if (history && isSameStatus(currentStatus(history), change)) return { statusSaved: true };

		const id = await saveStatus(locals.supabase, params.id, change);
		if (!id) return fail(500, { statusError: true });
		tellOtherMember(url.origin, params.id);
		// The page offers to undo exactly this change.
		return { statusSaved: true, undo: { id, status: change.status } };
	},

	/** Corrects whose queue place an application used (spec 7.14). */
	queuePlace: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { data, error: placeError } = await locals.supabase
			.from('listing_status')
			.update(queuePlaceUsed(formText(form, 'queue_place_of')))
			.eq('id', formText(form, 'id'))
			.eq('listing_id', params.id)
			.select('id');
		if (placeError || !data?.length) {
			console.error('Correcting the queue place failed', placeError?.code, placeError?.message);
			return fail(500, { queuePlaceError: true });
		}
		return { queuePlaceSaved: true };
	},

	/** Takes back the member's own latest status change (spec 7.3). */
	undoStatus: async ({ request, locals }) => {
		const { error: undoError } = await locals.supabase.rpc('undo_listing_status', {
			p_id: formText(await request.formData(), 'id')
		});
		if (undoError) {
			console.error('Undoing a status change failed', undoError.code, undoError.message);
			return fail(409, { undoError: true });
		}
		return { statusUndone: true };
	},

	note: async ({ request, locals, params, url }) => {
		const form = await request.formData();
		const body = parseNoteForm(form);
		if (!body) return fail(400, { noteError: 'invalid' as const });

		const writtenByApp = formText(form, 'source') === 'reply';
		const noteId = await saveNote(locals.supabase, params.id, body, {
			writtenByApp,
			...(formText(form, 'source') === 'impression' && { writtenDuring: 'impression' as const })
		});
		if (!noteId) return fail(500, { noteError: 'failed' as const });
		if (!writtenByApp) tellOtherMember(url.origin, params.id);
		// Notes cannot be updated: a corrected one takes the old one's place.
		// RLS allows deleting only your own.
		const replaces = formText(form, 'replaces');
		if (replaces) {
			const { error: replaceError } = await locals.supabase
				.from('listing_note')
				.delete()
				.eq('id', replaces)
				.eq('listing_id', params.id);
			if (replaceError) console.error('Replacing note failed', replaceError.code);
		}
		return { noteSaved: true, noteId };
	},

	/** A message the member sent the landlord: saved as a note, optionally marking the listing applied (spec 7.6). */
	sent: async ({ request, locals, params, url }) => {
		const parsed = parseSentForm(await request.formData());
		if (!parsed.ok) return fail(400, { sentError: true });

		const noteId = await saveNote(locals.supabase, params.id, sentNote(parsed.body), {
			writtenByApp: true
		});
		if (!noteId) return fail(500, { sentError: true });

		let statusId: string | null = null;
		if (parsed.markApplied) {
			const { data: history } = await locals.supabase
				.from('listing_status')
				.select('status, changed_at')
				.eq('listing_id', params.id);
			if (shouldMarkApplied(currentStatus(history ?? [])?.status)) {
				statusId = await saveStatus(locals.supabase, params.id, {
					status: 'applied',
					viewing_at: null,
					answer_by: null
				});
				if (!statusId) {
					// Both or neither: the page takes both back, and saving again
					// must not leave the note there twice.
					const { error: removeError } = await locals.supabase
						.from('listing_note')
						.delete()
						.eq('id', noteId)
						.eq('listing_id', params.id);
					if (removeError) console.error('Removing the sent note failed', removeError.code);
					return fail(500, { sentError: true });
				}
			}
		}
		if (statusId) tellOtherMember(url.origin, params.id);
		return { sentSaved: true, sentApplied: statusId !== null, noteId, statusId };
	},

	/**
	 * The template and language the member just copied or opened a message
	 * with, so the next listing starts there (spec 7.6). Best effort: the
	 * composer does not wait for it.
	 */
	remember: async ({ request, locals }) => {
		const choice = parseChoiceForm(await request.formData());
		if (!choice) return fail(400);
		const { error } = await locals.supabase
			.from('user_preferences')
			.update({ message_template_id: choice.templateId, message_language: choice.language })
			.eq('user_id', locals.user!.id);
		if (error) {
			console.error('Remembering the message choice failed', error.code, error.message);
			return fail(500);
		}
		return { remembered: true };
	},

	/**
	 * A new share link in place of one that soon ends (spec 7.6), showing the
	 * same: the message is not left to make it. The old one ends by itself, as
	 * it may already have been sent.
	 */
	renewLink: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'link');
		const { data: old, error: readError } = await locals.supabase
			.from('share_link')
			.select('label, fields, rent_sek, language')
			.eq('id', id)
			.is('revoked_at', null)
			.gt('expires_at', new Date().toISOString())
			.maybeSingle();
		if (readError || !old) {
			if (readError) console.error('Reading a share link failed', readError.code);
			return fail(readError ? 500 : 404);
		}
		const { data: link, error: insertError } = await locals.supabase
			.from('share_link')
			.insert({
				...old,
				expires_at: new Date(Date.now() + RENEWED_LINK_DAYS * 86_400_000).toISOString()
			})
			.select('id')
			.single();
		if (insertError) {
			console.error('Renewing a share link failed', insertError.code, insertError.message);
			return fail(500);
		}
		return { renewedLink: link.id };
	},

	/**
	 * An AI draft of the message to the landlord (issue #22): from the message
	 * in the composer, the listing and only the finance fields ticked. Nothing
	 * is saved; the draft goes back into the composer.
	 */
	draft: async ({ request, locals, params }) => {
		const parsed = parseDraftForm(await request.formData());
		if (!parsed.ok) return fail(400, { draftError: parsed.problem });
		const result = await draftApplication(locals.supabase, params.id, parsed.value);
		if (!result.ok)
			return fail(result.reason === 'not_found' ? 404 : 503, { draftError: result.reason });
		return { draft: result.message };
	},

	/**
	 * What a landlord's pasted reply asks for or offers (issue #159). Nothing
	 * is saved here: the page shows the suggestions, and the member saves each
	 * one through `status`, `lastDay` or `note`.
	 */
	reply: async ({ request, locals }) => {
		const text = formText(await request.formData(), 'reply');
		if (!(await replyAvailable(locals.supabase)))
			return fail(503, { replyError: 'unavailable' as const });
		const result = await readReply(text, { locale: getLocale() });
		if (!result.ok) {
			const status = result.error === 'failed' || result.error === 'unavailable' ? 503 : 400;
			return fail(status, { replyError: result.error });
		}
		return {
			reply: result.reply,
			documents: await documentStates(locals.supabase, result.reply.documents)
		};
	},

	/**
	 * What a member said after a viewing, tidied into a note and suggested
	 * values (issue #196). Nothing is saved here: the note goes through `note`
	 * and the values through `rate`, once the member has looked at them.
	 */
	impression: async ({ request, locals }) => {
		const text = formText(await request.formData(), 'impression');
		if (!(await replyAvailable(locals.supabase)))
			return fail(503, { impressionError: 'unavailable' as const });
		const result = await readImpression(text);
		if (!result.ok) {
			const status = result.error === 'failed' || result.error === 'unavailable' ? 503 : 400;
			return fail(status, { impressionError: result.error });
		}
		return { impression: result.impression };
	},

	/** A step of the check before signing, ticked or not, for the household (spec 7.3). */
	signingCheck: async ({ request, locals, params }) => {
		const tick = parseSigningForm(await request.formData());
		if (!tick) return fail(400, { signingError: true });
		const { error: saveError } = await locals.supabase
			.from('signing_check')
			.upsert({ listing_id: params.id, ...tick }, { onConflict: 'listing_id,step' });
		if (saveError) {
			console.error('Saving the check failed', saveError.code, saveError.message);
			return fail(500, { signingError: true });
		}
		return { signingSaved: true };
	},

	/** The last application day the landlord gave, confirmed by the member (spec 7.3, 7.7). */
	lastDay: async ({ request, locals, params }) => {
		const day = formText(await request.formData(), 'closes_at');
		if (!isDay(day)) return fail(400, { lastDayError: true });
		const { error: saveError } = await locals.supabase.rpc('set_listing_last_day', {
			p_listing: params.id,
			p_day: day
		});
		if (saveError) {
			console.error('Saving the last day failed', saveError.code, saveError.message);
			return fail(500, { lastDayError: true });
		}
		return { lastDaySaved: true };
	},

	/** The way the balcony or windows face (spec 7.18), shared by the household; empty clears it. */
	facing: async ({ request, locals, params }) => {
		const facing = formText(await request.formData(), 'facing');
		if (facing && !isFacing(facing)) return fail(400, { facingError: true });
		const { error: saveError } = await locals.supabase.rpc('set_listing_facing', {
			p_listing: params.id,
			p_facing: isFacing(facing) ? facing : null
		});
		if (saveError) {
			console.error('Saving the facing failed', saveError.message);
			return fail(500, { facingError: true });
		}
		return { facingSaved: true };
	},

	/** Removes a wrong looked-up position, or takes it back (spec 7.8), for the household. */
	position: async ({ request, locals, params }) => {
		const rejected = formText(await request.formData(), 'rejected') === '1';
		const { error: saveError } = await locals.supabase.rpc('set_listing_position_rejected', {
			p_listing: params.id,
			p_rejected: rejected
		});
		if (saveError) {
			console.error('Saving the position failed', saveError.code, saveError.message);
			return fail(500, { positionError: true });
		}
		return { positionSaved: true };
	},

	/** The member's own rating after a viewing (spec 7.15), saved over any earlier one. */
	rate: async ({ request, locals, params }) => {
		const parsed = parseRatingForm(await request.formData());
		if (!parsed.ok) return fail(400, { ratingError: parsed.reason });

		const { error: saveError } = await locals.supabase
			.from('listing_rating')
			.upsert({ listing_id: params.id, ...parsed.rating }, { onConflict: 'listing_id,user_id' });
		if (saveError) {
			console.error('Saving rating failed', saveError.code, saveError.message);
			return fail(500, { ratingError: 'invalid' as const });
		}
		return { ratingSaved: true };
	},

	deleteRating: async ({ locals, params }) => {
		// RLS allows deleting only the member's own rating.
		const { error: deleteError } = await locals.supabase
			.from('listing_rating')
			.delete()
			.eq('listing_id', params.id)
			.eq('user_id', locals.user!.id);
		if (deleteError) {
			console.error('Deleting rating failed', deleteError.code, deleteError.message);
			return fail(500, { ratingError: 'invalid' as const });
		}
		return { ratingDeleted: true };
	},

	/** A member's own flag on a home, with their reason (spec 7.9), shared by the household. */
	flag: async ({ request, locals, params }) => {
		const reason = formText(await request.formData(), 'reason').trim();
		if (!reason || reason.length > 500 || hasPersonnummer(reason))
			return fail(400, { flagError: true });
		const { error: flagError } = await locals.supabase
			.from('scam_flag')
			.insert({ listing_id: params.id, reason });
		// 23505: the other member flagged it meanwhile; theirs stands.
		if (flagError) {
			console.error('Flagging the home failed', flagError.code, flagError.message);
			return fail(flagError.code === '23505' ? 409 : 500, { flagError: true });
		}
		return { flagSaved: true };
	},

	unflag: async ({ locals, params }) => {
		const { error: removeError } = await locals.supabase
			.from('scam_flag')
			.delete()
			.eq('listing_id', params.id)
			.is('sign', null);
		if (removeError) {
			console.error('Removing the flag failed', removeError.code, removeError.message);
			return fail(500, { flagError: true });
		}
		return { flagRemoved: true };
	},

	/** "We have checked, it is fine": the sign stays dismissed while the ad says the same. */
	dismiss: async ({ request, locals, params }) => {
		const sign = formText(await request.formData(), 'sign');
		if (!sign || sign.length > 300) return fail(400, { flagError: true });
		const { error: dismissError } = await locals.supabase
			.from('scam_flag')
			.insert({ listing_id: params.id, sign });
		// 23505: the other member already did.
		if (dismissError && dismissError.code !== '23505') {
			console.error('Dismissing a sign failed', dismissError.code, dismissError.message);
			return fail(500, { flagError: true });
		}
		return { signDismissed: true };
	},

	restore: async ({ request, locals, params }) => {
		const sign = formText(await request.formData(), 'sign');
		if (!sign) return fail(400, { flagError: true });
		const { error: restoreError } = await locals.supabase
			.from('scam_flag')
			.delete()
			.eq('listing_id', params.id)
			.eq('sign', sign);
		if (restoreError) {
			console.error('Restoring a sign failed', restoreError.code, restoreError.message);
			return fail(500, { flagError: true });
		}
		return { signRestored: true };
	},

	deleteNote: async ({ request, locals, params }) => {
		const id = formText(await request.formData(), 'id');
		// RLS allows deleting only your own notes.
		const { data, error: deleteError } = await locals.supabase
			.from('listing_note')
			.delete()
			.eq('id', id)
			.eq('listing_id', params.id)
			.select('id');
		if (deleteError || !data?.length) {
			if (deleteError) console.error('Deleting note failed', deleteError);
			return fail(400, { noteDeleteError: true });
		}
		return { noteDeleted: true };
	},

	hide: async ({ locals, params }) => {
		const { error: hideError } = await locals.supabase
			.from('listing_hidden')
			.insert({ listing_id: params.id });
		// 23505: the other member already hid it.
		if (hideError && hideError.code !== '23505') {
			console.error('Hiding listing failed', hideError);
			return fail(500, { hideError: true });
		}
		return { hidden: true };
	},

	unhide: async ({ locals, params }) => {
		const { error: unhideError } = await locals.supabase
			.from('listing_hidden')
			.delete()
			.eq('listing_id', params.id);
		if (unhideError) {
			console.error('Showing listing failed', unhideError);
			return fail(500, { hideError: true });
		}
		return { hidden: false };
	},

	delete: async ({ locals, params }) => {
		// RLS allows deleting only listings entered by hand.
		const { data, error: deleteError } = await locals.supabase
			.from('listing')
			.delete()
			.eq('id', params.id)
			.not('created_by', 'is', null)
			.select('id');
		if (deleteError || !data?.length) {
			if (deleteError) console.error('Deleting listing failed', deleteError);
			return fail(400, { deleteError: true });
		}
		redirect(303, '/');
	}
};

type SavedSummary = {
	text_hash: string;
	summary_sv: string;
	summary_en: string;
	red_flags: ListingRedFlag[];
	warning_signs: AiSign[] | null;
	model: string;
};

/**
 * The listing's AI summary in the member's language (issue #55). A saved one
 * whose text is unchanged comes at once; otherwise, with AI set up, one is
 * made now, so a pasted listing has its summary on first view.
 */
function listingSummary(
	supabase: App.Locals['supabase'],
	listing: Parameters<typeof ensureListingSummary>[1],
	saved: SavedSummary | null,
	checkSigns: boolean,
	locale: string
): ShownSummary | null | Promise<ShownSummary | null> {
	if (saved && saved.text_hash === textHash(listing.title, listing.description))
		return summaryIn(saved, locale);
	if (!aiEnabled() || !listing.description?.trim()) return null;
	return aiSwitchedOn(supabase)
		.then((on) =>
			on ? ensureListingSummary(createAdminClient(), listing, saved, { checkSigns }) : null
		)
		.then((summary) => summary && summaryIn(summary, locale))
		.catch((err) => {
			console.error('Listing summary failed', err instanceof Error ? err.message : err);
			return null;
		});
}
