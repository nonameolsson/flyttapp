import type { SupabaseClient } from '@supabase/supabase-js';
import { lettingOf } from '#lib/letting.ts';
import { sortOngoing, viewingOver, type OngoingHome } from '#lib/listings/ongoing.ts';
import { isOpenQuestion, opinionStage } from '#lib/listings/opinions.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { isSentNote } from '#lib/messages.ts';
import { haveISaid, onlyRating, splitRatings } from '#lib/ratings.ts';
import { scoreListing, type ScoringPreferences } from '#lib/scoring.ts';
import { conditionFor } from '#lib/server/listing-condition.ts';
import { loadCommute } from '#lib/server/places.ts';
import type { Database, ListingRatingView, UserPreferences } from '#lib/supabase/database.types.ts';

type Client = SupabaseClient<Database>;

/** Far more homes than a household follows; the newest, should there be more. */
const LIMIT = 300;

const UNTOUCHED = { status: 'new', viewing_at: null, answer_by: null, changed_by: null } as const;

/**
 * The homes the household has acted on, for På gång (spec 7.3), also those
 * whose ad is gone: an offer usually comes after it is taken down. Null when
 * they could not be read. A home the other member asks `me` about is here
 * also when nobody has acted on it.
 */
export async function loadOngoing(supabase: Client, me: string): Promise<OngoingHome[] | null> {
	const [acted, questions] = await Promise.all([
		supabase
			.from('listing')
			.select(
				`id, title, address, type, rent_sek, rooms, closes_at, contract_type, removed_at, kept_waiting_at,
				listing_source (source),
				listing_image (url, position),
				listing_status!inner (status, viewing_at, answer_by, changed_at, changed_by),
				listing_hidden (hidden_at)`
			)
			.is('removed_by_admin_at', null)
			.order('first_seen_at', { ascending: false })
			.limit(LIMIT),
		supabase
			.from('listing_opinion')
			.select('listing_id, stage, asked_by, asked_at, answered_at')
			.eq('user_id', me)
			.not('asked_at', 'is', null)
	]);
	const { error } = acted;
	// Without the questions the page only leaves them out.
	if (questions.error) console.error('Loading the questions failed', questions.error.message);
	const open = (questions.data ?? []).filter(isOpenQuestion);
	const here = new Set(acted.data?.map(({ id }) => id));
	const elsewhere = [...new Set(open.map((question) => question.listing_id))].filter(
		(id) => !here.has(id)
	);
	let data = acted.data ?? [];
	if (!error && elsewhere.length > 0) {
		const { data: asked, error: askedError } = await supabase
			.from('listing')
			.select(
				`id, title, address, type, rent_sek, rooms, closes_at, contract_type, removed_at, kept_waiting_at,
				listing_source (source),
				listing_image (url, position),
				listing_status (status, viewing_at, answer_by, changed_at, changed_by),
				listing_hidden (hidden_at)`
			)
			.is('removed_by_admin_at', null)
			.in('id', elsewhere);
		if (askedError) console.error('Loading the homes asked about failed', askedError.message);
		data = [...data, ...(asked ?? [])];
	}
	if (error) {
		console.error('Loading the homes under way failed', error.code, error.message);
		return null;
	}
	const rows = data.flatMap((row) => {
		if (row.listing_hidden) return [];
		const status = currentStatus(row.listing_status);
		if (status && status.status !== 'new') return [{ row, status }];
		const question = open.find(({ listing_id }) => listing_id === row.id);
		return question
			? [{ row, status: { ...UNTOUCHED, ...status, changed_at: question.asked_at! } }]
			: [];
	});

	const ratingRows = new Map<string, ListingRatingView[]>();
	const saidYes = new Set<string>();
	const letterAt = new Map<string, string>();
	// The viewings that are over: have they written to the landlord since?
	const seenAt = new Map(
		rows.flatMap(({ row, status }) =>
			status.status === 'viewing_booked' &&
			status.viewing_at &&
			viewingOver({ viewingAt: status.viewing_at }, new Date())
				? [[row.id, Date.parse(status.viewing_at)] as const]
				: []
		)
	);
	// A letter sent to ask again starts the wait for an answer over.
	const writtenTo = [
		...seenAt.keys(),
		...rows.filter(({ status }) => status.status === 'applied').map(({ row }) => row.id)
	];
	if (rows.length > 0) {
		const [{ data: ratings, error: ratingsError }, { data: notes, error: notesError }] =
			await Promise.all([
				supabase.rpc('listing_ratings', { p_listings: rows.map(({ row }) => row.id) }),
				writtenTo.length > 0
					? supabase
							.from('listing_note')
							.select('listing_id, body, created_at')
							.in('listing_id', writtenTo)
					: { data: [], error: null }
			]);
		// Without them the page asks for what may be done already.
		if (notesError) console.error('Loading sent letters failed', notesError.message);
		for (const { listing_id, body, created_at } of notes ?? []) {
			if (!isSentNote(body)) continue;
			if (created_at > (letterAt.get(listing_id) ?? '')) letterAt.set(listing_id, created_at);
			const seen = seenAt.get(listing_id);
			if (seen !== undefined && Date.parse(created_at) > seen) saidYes.add(listing_id);
		}
		// Without them the page asks for a rating that may be given already.
		if (ratingsError) console.error('Loading ratings failed', ratingsError.message);
		for (const row of ratings ?? [])
			ratingRows.set(row.listing_id, [...(ratingRows.get(row.listing_id) ?? []), row]);
	}

	return rows.map(({ row, status }) => {
		const ratings = splitRatings(ratingRows.get(row.id) ?? []);
		const only = onlyRating(ratings);
		const mine = ratings.mine?.overall ?? null;
		const theirs = ratings.other?.overall ?? null;
		const stage = opinionStage(
			row.listing_status,
			Boolean(ratings.mine || ratings.other),
			new Date()
		);
		return {
			id: row.id,
			title: row.title,
			address: row.address,
			type: row.type,
			rent_sek: row.rent_sek,
			rooms: row.rooms,
			closes_at: row.closes_at,
			image: [...row.listing_image].sort((a, b) => a.position - b.position)[0]?.url ?? null,
			byQueue:
				lettingOf(
					row.contract_type,
					row.listing_source.map(({ source }) => source)
				) === 'queue',
			adGone: row.removed_at !== null,
			status: status.status,
			changedAt: status.changed_at,
			viewingAt: status.viewing_at,
			answerBy: status.answer_by,
			notInterested: false,
			rated: haveISaid(ratings),
			// One about an earlier stage has had its time.
			asked: open.some((question) => question.listing_id === row.id && question.stage === stage)
				? stage
				: null,
			otherRated: ratings.other !== null,
			changedBy: status.changed_by,
			score: null,
			saidYes: saidYes.has(row.id),
			letterAt: letterAt.get(row.id) ?? null,
			keptWaitingAt: row.kept_waiting_at,
			mean: mine !== null && theirs !== null ? (mine + theirs) / 2 : null,
			only: only && only.overall !== null ? { overall: only.overall, own: only.own } : null,
			someoneAway: ratings.iWasAway || ratings.otherWasAway,
			awaitsOther: ratings.iWasAway && !ratings.otherWasAway && ratings.other === null
		};
	});
}

/**
 * The reader's score of the saved homes, as Hitta works it out, by listing id.
 * A nicety: without it the page lists them as they were saved.
 */
export async function scoreSaved(
	supabase: Client,
	homes: readonly OngoingHome[],
	preferences: ScoringPreferences & Pick<UserPreferences, 'commute_mode' | 'commute_place_ids'>,
	areas: Parameters<typeof scoreListing>[2],
	now = new Date()
): Promise<Record<string, number>> {
	const ids = homes.filter(({ status }) => status === 'saved').map(({ id }) => id);
	if (ids.length === 0) return {};
	const [{ data, error }, commute] = await Promise.all([
		supabase
			.from('listing')
			.select(
				`id, title, description, lat, lng, rooms, size_m2, rent_sek, utilities_sek, balcony,
				garden, build_year, renovation_year, available_from, available_to, contract_type,
				first_seen_at,
				listing_source (source, posted_at),
				listing_condition (text_hash, level)`
			)
			.in('id', ids),
		loadCommute(supabase, preferences, ids)
	]);
	if (error) {
		console.error('Loading the saved homes to score failed', error.code, error.message);
		return {};
	}
	return Object.fromEntries(
		data.map(({ listing_source, listing_condition, ...listing }) => [
			listing.id,
			scoreListing(
				{
					...listing,
					sources: listing_source,
					condition: conditionFor(listing_condition, listing.title, listing.description),
					commute: commute[listing.id] ?? null
				},
				preferences,
				areas,
				now
			).score
		])
	);
}

/**
 * How many homes have something to do today, for the mark on the tab and for
 * opening on På gång. A nicety: 0 when it could not be read.
 */
export async function countDueToday(
	supabase: Client,
	userId: string,
	now = new Date()
): Promise<number> {
	const [homes, preferences] = await Promise.all([
		supabase
			.from('listing')
			.select(
				`id, title, address, type, closes_at, contract_type, removed_at,
				listing_source (source),
				listing_status!inner (status, viewing_at, answer_by, changed_at),
				listing_hidden (hidden_at)`
			)
			.is('removed_by_admin_at', null)
			.order('first_seen_at', { ascending: false })
			.limit(LIMIT),
		supabase.from('user_preferences').select('time_zone').eq('user_id', userId).maybeSingle()
	]);
	if (homes.error) {
		console.error('Counting what is due today failed', homes.error.message);
		return 0;
	}
	const open = homes.data.flatMap((home): OngoingHome[] => {
		const status = currentStatus(home.listing_status);
		if (!status || home.listing_hidden) return [];
		return [
			{
				id: home.id,
				title: home.title,
				address: home.address,
				type: home.type,
				closes_at: home.closes_at,
				rent_sek: null,
				rooms: null,
				image: null,
				byQueue:
					lettingOf(
						home.contract_type,
						home.listing_source.map(({ source }) => source)
					) === 'queue',
				adGone: home.removed_at !== null,
				status: status.status,
				changedAt: status.changed_at,
				viewingAt: status.viewing_at,
				answerBy: status.answer_by,
				notInterested: false,
				rated: false,
				asked: null,
				otherRated: false,
				changedBy: null,
				score: null,
				saidYes: false,
				letterAt: null,
				keptWaitingAt: null,
				mean: null,
				only: null,
				someoneAway: false,
				awaitsOther: false
			}
		];
	});
	const timeZone = preferences.data?.time_zone ?? 'Europe/Stockholm';
	return sortOngoing(open, timeZone, now).todo.filter((step) => step.today).length;
}
