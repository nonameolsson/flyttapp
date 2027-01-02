import { waitUntil } from '@vercel/functions';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Notice } from '#lib/alerts.ts';
import { opinionNotices, opinionPushes, type OpinionItem } from '#lib/opinion-notices.ts';
import { noteNotices, notePushes, type NoteNoticeHome } from '#lib/note-notices.ts';
import { todayIn } from '#lib/queues.ts';
import { taskNotices, type TaskItem } from '#lib/task-notices.ts';
import { ratingNotices, ratingPushes, type RatingItem } from '#lib/rating-notices.ts';
import {
	statusNotices,
	statusNoticesHeld,
	statusPushes,
	takenBack,
	wantsToKnow,
	type StatusNoticeChange
} from '#lib/status-notices.ts';
import type {
	Database,
	PendingNoteRecipient,
	PendingOpinionRecipient,
	PendingRatingRecipient,
	PendingStatusRecipient,
	PendingTaskRecipient
} from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import { vapidDetails, webPushSender, type PushSender } from './push.ts';
import { createAdminClient } from './supabase.ts';

/**
 * Tells a member when the other member changes a listing's status, books a
 * viewing, writes a note, rates a home, gives them a moving task, or asks or answers what they think of it (spec
 * 7.4). The database queues each (`status_notice`, `note_notice`, `opinion_notice`, `rating_notice`, `move_task_notice`);
 * `tellOtherMember()` sends it shortly after the change, once it can no longer
 * be undone, and the hourly run sends what was left: held by quiet hours, or
 * not delivered. A change is taken off the queue before it is sent, so two
 * overlapping runs never send the same one, and put back when no device
 * received it. A member without push gets it in the in-app list only.
 */

/** A little longer than the 15 seconds `pending_status_notices()` lets a change settle. */
const SETTLE_MS = 17_000;

/** As long after the latest given task as `pending_move_task_notices()` waits for another. */
const GIVEN_MS = 32_000;

/** After this a change is no longer news; `pending_status_notices()` leaves it out. */
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

export type StatusNoticeRunResult = {
	/** Members with changes to be told about. */
	members: number;
	/** Listings told about by push (one summary can cover several). */
	sent: number;
	/** Listings told about in the in-app list only, for members without push. */
	recorded: number;
	/** Listings held for quiet hours. */
	held: number;
	/** Listings that could not be delivered to any device; retried by the hourly run. */
	failed: number;
	/** Subscriptions removed because the push service said they are gone. */
	removedSubscriptions: number;
};

const nothingSent = (): StatusNoticeRunResult => ({
	members: 0,
	sent: 0,
	recorded: 0,
	held: 0,
	failed: 0,
	removedSubscriptions: 0
});

/** A member in a queue's answer, with what there is to tell them about. */
type Recipient = Pick<PendingStatusRecipient, 'user_id' | 'subscriptions'> & {
	preferences: Parameters<typeof statusNoticesHeld>[0];
};

/** What differs between the queues: status changes, notes, ratings, and questions with their answers. */
type Queue<R extends Recipient, C> = {
	/** Members with something settled to be told. */
	load(): PromiseLike<{ data: R[] | null; error: { message: string } | null }>;
	items(recipient: R): C[];
	/** Takes the items' rows off the queue; answers the ids this run got. */
	take(userId: string, items: C[]): PromiseLike<Set<string> | { error: string }>;
	/** Whether an item is still to be told, given the rows this run got. */
	wanted(item: C, ours: Set<string>, recipient: R): boolean;
	notices(items: C[], recipient: R): Notice[];
	pushes(items: C[], recipient: R): Notice[];
	putBack(userId: string, items: C[], ours: Set<string>): PromiseLike<{ error: unknown }>;
};

async function sendQueue<R extends Recipient, C>(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	queue: Queue<R, C>,
	now: Date,
	result: StatusNoticeRunResult
): Promise<void> {
	const { data: recipients, error } = await queue.load();
	if (error || !recipients) {
		throw new Error(`Loading pending notices failed: ${error?.message}`);
	}

	for (const recipient of recipients) {
		result.members += 1;
		const items = queue.items(recipient);
		// Without a sender (push not set up) every member is in-app only.
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && statusNoticesHeld(recipient.preferences, now)) {
			result.held += items.length;
			continue;
		}

		const ours = await queue.take(recipient.user_id, items);
		if ('error' in ours) {
			console.error('Taking notices off the queue failed', ours.error);
			result.failed += items.length;
			continue;
		}
		const told = items.filter((item) => queue.wanted(item, ours, recipient));
		if (told.length === 0) continue;

		const notices = queue.notices(told, recipient);
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(
						admin,
						devices,
						queue.pushes(told, recipient),
						send,
						await unreadWith(admin, recipient.user_id, notices)
					)
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;

		if (delivered || devices.length === 0) {
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += told.length;
			else result.recorded += told.length;
		} else {
			const { error: returnError } = await queue.putBack(recipient.user_id, told, ours);
			if (returnError) console.error('Putting notices back failed', returnError);
			result.failed += told.length;
		}
	}
}

function statusQueue(
	admin: SupabaseClient<Database>,
	listingId: string | undefined,
	now: Date
): Queue<PendingStatusRecipient, StatusNoticeChange> {
	return {
		load: () => admin.rpc('pending_status_notices', { p_listing: listingId ?? null }),
		items: (recipient) => recipient.changes,
		take: async (userId, changes) => {
			const { data, error } = await admin
				.from('status_notice')
				.delete()
				.eq('user_id', userId)
				.in(
					'status_id',
					changes.flatMap((change) => change.notices.map((notice) => notice.status_id))
				)
				.select('status_id');
			return error ? { error: error.message } : new Set(data.map((row) => row.status_id));
		},
		wanted: (change, ours, recipient) =>
			!takenBack(change) &&
			wantsToKnow(change, recipient.preferences.notify_status_changes, now) &&
			change.notices.some((notice) => ours.has(notice.status_id)),
		notices: (changes, recipient) => statusNotices(changes, recipient, now),
		pushes: (changes, recipient) => statusPushes(changes, recipient, now),
		putBack: (userId, changes, ours) =>
			admin
				.from('status_notice')
				.insert(
					changes.flatMap((change) =>
						change.notices
							.filter((notice) => ours.has(notice.status_id))
							.map((notice) => ({ ...notice, user_id: userId }))
					)
				)
	};
}

function noteQueue(
	admin: SupabaseClient<Database>,
	listingId: string | undefined,
	done: boolean
): Queue<PendingNoteRecipient, NoteNoticeHome> {
	return {
		load: () => admin.rpc('pending_note_notices', { p_listing: listingId ?? null, p_done: done }),
		items: (recipient) => recipient.homes,
		take: async (userId, homes) => {
			const { data, error } = await admin
				.from('note_notice')
				.delete()
				.eq('user_id', userId)
				.in(
					'note_id',
					homes.flatMap((home) => home.notices.map((notice) => notice.note_id))
				)
				.select('note_id');
			return error ? { error: error.message } : new Set(data.map((row) => row.note_id));
		},
		wanted: (home, ours) => home.notices.some((notice) => ours.has(notice.note_id)),
		notices: (homes, recipient) => noteNotices(homes, recipient.language),
		pushes: (homes, recipient) => notePushes(homes, recipient.language),
		putBack: (userId, homes, ours) =>
			admin
				.from('note_notice')
				.insert(
					homes.flatMap((home) =>
						home.notices
							.filter((notice) => ours.has(notice.note_id))
							.map(({ note_id, created_at }) => ({ note_id, created_at, user_id: userId }))
					)
				)
	};
}

const opinionKey = (item: Pick<OpinionItem, 'kind' | 'stage'>, listingId: string) =>
	`${listingId}/${item.stage}/${item.kind}`;

function opinionQueue(
	admin: SupabaseClient<Database>,
	listingId: string | undefined
): Queue<PendingOpinionRecipient, OpinionItem> {
	return {
		load: () => admin.rpc('pending_opinion_notices', { p_listing: listingId ?? null }),
		items: (recipient) => recipient.items,
		take: async (userId, items) => {
			const taken = new Set<string>();
			for (const item of items) {
				const { data, error } = await admin
					.from('opinion_notice')
					.delete()
					.eq('user_id', userId)
					.eq('listing_id', item.listing.id)
					.eq('stage', item.stage)
					.eq('kind', item.kind)
					.select('listing_id');
				// What was taken before it is still told.
				if (error && taken.size === 0) return { error: error.message };
				if (error) console.error('Taking a question off the queue failed', error.message);
				else if (data.length > 0) taken.add(opinionKey(item, item.listing.id));
			}
			return taken;
		},
		wanted: (item, ours) => ours.has(opinionKey(item, item.listing.id)),
		notices: (items, recipient) => opinionNotices(items, recipient.language),
		pushes: (items, recipient) => opinionPushes(items, recipient.language),
		putBack: (userId, items) =>
			admin.from('opinion_notice').insert(
				items.map(({ kind, stage, created_at, listing }) => ({
					listing_id: listing.id,
					stage,
					kind,
					created_at,
					user_id: userId
				}))
			)
	};
}

/** A rating follows the setting for what the other member does: told unless it is off. */
function ratingQueue(
	admin: SupabaseClient<Database>,
	listingId: string | undefined
): Queue<PendingRatingRecipient, RatingItem> {
	return {
		load: () => admin.rpc('pending_rating_notices', { p_listing: listingId ?? null }),
		items: (recipient) => recipient.items,
		take: async (userId, items) => {
			const { data, error } = await admin
				.from('rating_notice')
				.delete()
				.eq('user_id', userId)
				.in(
					'listing_id',
					items.map((item) => item.listing.id)
				)
				.select('listing_id');
			return error ? { error: error.message } : new Set(data.map((row) => row.listing_id));
		},
		wanted: (item, ours, recipient) =>
			recipient.preferences.notify_status_changes !== 'off' && ours.has(item.listing.id),
		notices: (items, recipient) => ratingNotices(items, recipient.language),
		pushes: (items, recipient) => ratingPushes(items, recipient.language),
		putBack: (userId, items) =>
			admin.from('rating_notice').insert(
				items.map(({ listing, created_at }) => ({
					listing_id: listing.id,
					user_id: userId,
					created_at
				}))
			)
	};
}

/** Given tasks follow the same setting; all of a member's become one notice. */
function taskQueue(
	admin: SupabaseClient<Database>,
	planId: string | undefined,
	now: Date
): Queue<PendingTaskRecipient, TaskItem> {
	const todayOf = ({ preferences }: PendingTaskRecipient) => todayIn(preferences.time_zone, now);
	return {
		load: () => admin.rpc('pending_move_task_notices', { p_plan: planId ?? null }),
		items: (recipient) => recipient.items,
		take: async (userId, items) => {
			const { data, error } = await admin
				.from('move_task_notice')
				.delete()
				.eq('user_id', userId)
				.in(
					'task_id',
					items.map((item) => item.task.id)
				)
				.select('task_id');
			return error ? { error: error.message } : new Set(data.map((row) => row.task_id));
		},
		wanted: (item, ours, recipient) =>
			recipient.preferences.notify_status_changes !== 'off' && ours.has(item.task.id),
		notices: (items, recipient) =>
			taskNotices(items, recipient.language, recipient.user_id, todayOf(recipient)),
		pushes: (items, recipient) =>
			taskNotices(items, recipient.language, recipient.user_id, todayOf(recipient)),
		putBack: (userId, items) =>
			admin.from('move_task_notice').insert(
				items.map(({ task, given_by, created_at }) => ({
					task_id: task.id,
					user_id: userId,
					given_by,
					created_at
				}))
			)
	};
}

/** Questions and answers first, then status changes, notes, ratings and given tasks; the counts are of them all together. */
export async function sendStatusNotices(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	{
		listingId,
		done = false,
		now = new Date()
	}: { listingId?: string; done?: boolean; now?: Date } = {}
): Promise<StatusNoticeRunResult> {
	const result = nothingSent();
	await sendQueue(admin, send, opinionQueue(admin, listingId), now, result);
	await sendQueue(admin, send, statusQueue(admin, listingId, now), now, result);
	await sendQueue(admin, send, noteQueue(admin, listingId, done), now, result);
	await sendQueue(admin, send, ratingQueue(admin, listingId), now, result);
	// One listing's changes were asked for: its tasks are sent on their own.
	if (!listingId) await sendQueue(admin, send, taskQueue(admin, undefined, now), now, result);
	return result;
}

/** Tells of the moving tasks one member gave the other, in one plan. */
export async function sendTaskNotices(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	{ planId, now = new Date() }: { planId: string; now?: Date }
): Promise<StatusNoticeRunResult> {
	const result = nothingSent();
	await sendQueue(admin, send, taskQueue(admin, planId, now), now, result);
	return result;
}

/** The hourly run's stage: everything still queued, then what is too old to tell. */
export async function runStatusNotices(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<StatusNoticeRunResult> {
	const vapid = vapidDetails(origin);
	const result = await sendStatusNotices(admin, vapid ? webPushSender(vapid) : null);
	const before = new Date(Date.now() - KEEP_MS).toISOString();
	for (const table of [
		'status_notice',
		'note_notice',
		'opinion_notice',
		'rating_notice',
		'move_task_notice'
	] as const) {
		const { error } = await admin.from(table).delete().lt('created_at', before);
		if (error) console.error(`Pruning ${table} failed`, error.message);
	}
	return result;
}

/**
 * Tells the other member about a status change, note, rating, question or answer just saved on a listing, after
 * the answer has gone out and the change has settled. Call it wherever a
 * status or a member's note is saved. A failure is logged; the hourly run then sends it.
 */
export function tellOtherMember(
	origin: string,
	listingId: string,
	{ done = false }: { done?: boolean } = {}
): void {
	tellLater(origin, SETTLE_MS, (admin, send) =>
		sendStatusNotices(admin, send, { listingId, done })
	);
}

/**
 * Tells the other member about a moving task just given to them (spec 7.19),
 * once no other has followed it for a while: several in a row are one notice.
 */
export function tellOfGivenTask(origin: string, planId: string): void {
	tellLater(origin, GIVEN_MS, (admin, send) => sendTaskNotices(admin, send, { planId }));
}

/** Runs `tell` with the server's own client, so long after the answer has gone out. */
export function tellLater(
	origin: string,
	after: number,
	tell: (admin: SupabaseClient<Database>, send: PushSender | null) => Promise<unknown>
): void {
	waitUntil(
		(async () => {
			await new Promise((resolve) => setTimeout(resolve, after));
			try {
				const vapid = vapidDetails(origin);
				await tell(createAdminClient(), vapid ? webPushSender(vapid) : null);
			} catch (err) {
				console.error(
					'Telling the other member failed',
					err instanceof Error ? err.message : String(err)
				);
			}
		})()
	);
}
