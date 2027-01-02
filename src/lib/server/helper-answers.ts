import type { SupabaseClient } from '@supabase/supabase-js';
import type { Notice } from '#lib/alerts.ts';
import { addressNotice, answersNotice, eveNotice, weatherNotice } from '#lib/invite.ts';
import { costNamesNotice } from '#lib/move-costs.ts';
import { photosNotice } from '#lib/memories.ts';
import { remindersHeld } from '#lib/reminders.ts';
import type { Database, PendingAddressNotice } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { sendLateNotices } from './late-notices.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import type { PushSender } from './push.ts';

/**
 * Tells the members when friends have answered the invite to help with the move
 * (spec 7.19). It runs once an hour with the other reminders, so that an evening when
 * a whole group answers gives one notice an hour and not thirty. Quiet hours hold it
 * until the morning. As with moving reminders it is recorded before it is sent, and
 * taken back when no device received it.
 */

export type HelperAnswersRunResult = {
	/** Members with answers they had not been told about. */
	members: number;
	/** Told by push. */
	sent: number;
	/** Told in the in-app list only. */
	recorded: number;
	held: number;
	/** Not delivered to any device; tried again in the next run. */
	failed: number;
	removedSubscriptions: number;
	/** Members told that friends can see the addresses. */
	addresses: number;
	/** Members told, the evening before, to remind the friends. */
	eves: number;
	/** Members told, two days before, that the weather may be bad. */
	weathers: number;
	/** Members told that a friend is late, when that was not said at once. */
	lates: number;
	/** Members told that friends' photos wait to be looked at. */
	photos: number;
	/** Members told that the name of a friend they owe money is deleted soon. */
	costNames: number;
	/** People deleted because their move is over. */
	pruned: number;
	/** Friends' photos deleted because nobody saved them. */
	prunedPhotos: number;
	error?: string;
};

export async function sendHelperAnswers(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<HelperAnswersRunResult> {
	const result: HelperAnswersRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0,
		addresses: 0,
		eves: 0,
		weathers: 0,
		lates: 0,
		photos: 0,
		costNames: 0,
		pruned: 0,
		prunedPhotos: 0
	};
	// First, as the pages promise it, whatever happens to the notices.
	const pruned = await admin.rpc('prune_move_helpers');
	if (pruned.error) result.error = `Removing helpers failed: ${pruned.error.message}`;
	else result.pruned = pruned.data;
	const photos = await admin.rpc('prune_move_photos');
	if (photos.error) result.error ??= `Removing friends' photos failed: ${photos.error.message}`;
	else result.prunedPhotos = photos.data;

	const { data: recipients, error } = await admin.rpc('pending_helper_answers');
	if (error) throw new Error(`Loading helpers' answers failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		const { plan_id, user_id, subscriptions, until } = recipient;
		const devices = send ? subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += 1;
			continue;
		}
		const { error: claimError } = await admin
			.from('move_helper_notice')
			.upsert({ plan_id, user_id, told_until: until }, { onConflict: 'plan_id,user_id' });
		if (claimError) {
			console.error("Recording a notice of helpers' answers failed", claimError);
			result.failed += 1;
			continue;
		}

		const notices = [answersNotice(recipient)];
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(admin, devices, notices, send, await unreadWith(admin, user_id, notices))
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;
		if (delivered || devices.length === 0) {
			await recordNotifications(admin, user_id, notices, now);
			if (delivered) result.sent += 1;
			else result.recorded += 1;
			continue;
		}
		result.failed += 1;
		const { error: undoError } = recipient.told_until
			? await admin
					.from('move_helper_notice')
					.update({ told_until: recipient.told_until })
					.match({ plan_id, user_id })
			: await admin.from('move_helper_notice').delete().match({ plan_id, user_id });
		if (undoError) console.error("Releasing a notice of helpers' answers failed", undoError);
	}
	result.addresses = await tellOnce(admin, send, now, result, {
		what: 'an address notice',
		load: () => admin.rpc('pending_address_notices'),
		table: 'move_address_notice',
		row: (day) => ({ shown_on: day }),
		day: ({ shown_on }) => shown_on,
		notice: addressNotice
	});
	result.eves = await tellOnce(admin, send, now, result, {
		what: 'a notice the evening before',
		load: () => admin.rpc('pending_move_eves'),
		table: 'move_eve_notice',
		row: (day) => ({ day }),
		day: ({ day }) => day,
		notice: eveNotice
	});
	result.weathers = await tellOnce(admin, send, now, result, {
		what: 'a notice of the weather',
		load: async () => {
			const { data, error } = await admin.rpc('pending_move_weather');
			// Most moves have no clear risk, and then there is nothing to say.
			const notices = data?.flatMap((recipient) => {
				const notice = weatherNotice(recipient);
				return notice ? [{ ...recipient, notice }] : [];
			});
			return { data: notices ?? null, error };
		},
		table: 'move_weather_notice',
		row: (day) => ({ day }),
		day: ({ day }) => day,
		notice: ({ notice }) => notice
	});
	result.photos = await tellOnce(admin, send, now, result, {
		what: "a notice of friends' photos",
		load: () => admin.rpc('pending_photo_notices'),
		table: 'move_photo_notice',
		row: (day) => ({ day }),
		day: ({ day }) => day,
		notice: photosNotice
	});
	result.costNames = await tellOnce(admin, send, now, result, {
		what: 'a notice of friends who are owed money',
		load: () => admin.rpc('pending_cost_names'),
		table: 'move_cost_notice',
		row: (day) => ({ day }),
		day: ({ day }) => day,
		notice: costNamesNotice
	});
	try {
		result.lates = await sendLateNotices(admin, send, now);
	} catch (err) {
		result.error ??= err instanceof Error ? err.message : String(err);
	}
	return result;
}

type Due = Pick<
	PendingAddressNotice,
	'plan_id' | 'user_id' | 'subscriptions' | 'preferences' | 'told'
>;

/**
 * Tells each member once about a day of the move: that the addresses have begun to show, or
 * that friends help tomorrow. Returns how many were told.
 */
async function tellOnce<T extends Due>(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now: Date,
	result: HelperAnswersRunResult,
	about: {
		what: string;
		load: () => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
		table:
			| 'move_address_notice'
			| 'move_eve_notice'
			| 'move_weather_notice'
			| 'move_photo_notice'
			| 'move_cost_notice';
		/** The column that says which day a member knows of. */
		row: (day: string) => { shown_on: string } | { day: string };
		day: (recipient: T) => string;
		notice: (recipient: T) => Notice;
	}
): Promise<number> {
	let told = 0;
	const { data: recipients, error } = await about.load();
	if (error) {
		result.error ??= `Loading ${about.what} failed: ${error.message}`;
		return told;
	}
	// The tables differ only in the name of the day.
	const table = admin.from(about.table as 'move_eve_notice');
	const row = (day: string) => about.row(day) as { day: string };
	for (const recipient of recipients ?? []) {
		const { plan_id, user_id, subscriptions } = recipient;
		const devices = send ? subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += 1;
			continue;
		}
		const { error: claimError } = await table.upsert(
			{ plan_id, user_id, ...row(about.day(recipient)) },
			{ onConflict: 'plan_id,user_id' }
		);
		if (claimError) {
			console.error(`Recording ${about.what} failed`, claimError);
			result.failed += 1;
			continue;
		}
		const notices = [about.notice(recipient)];
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(admin, devices, notices, send, await unreadWith(admin, user_id, notices))
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;
		if (delivered || devices.length === 0) {
			await recordNotifications(admin, user_id, notices, now);
			told += 1;
			continue;
		}
		result.failed += 1;
		const { error: undoError } = recipient.told
			? await table.update(row(recipient.told)).match({ plan_id, user_id })
			: await table.delete().match({ plan_id, user_id });
		if (undoError) console.error(`Releasing ${about.what} failed`, undoError);
	}
	return told;
}
