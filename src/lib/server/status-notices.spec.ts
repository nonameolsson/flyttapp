import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type {
	Database,
	PendingNoteRecipient,
	PendingOpinionRecipient,
	PendingRatingRecipient,
	PendingTaskRecipient,
	PendingStatusRecipient
} from '#lib/supabase/database.types.ts';
import type { PushOutcome, PushSender } from './push.ts';
import { sendStatusNotices, sendTaskNotices } from './status-notices.ts';

// 13:00 and 23:00 in Stockholm: outside and inside the quiet hours.
const DAY = new Date('2027-01-05T12:00:00Z');
const NIGHT = new Date('2027-01-05T22:00:00Z');

const notice = { status_id: 'status-1', created_at: '2027-01-05T11:59:00Z' };

/** A made-up member with one device, whose other member saved a home. */
function recipient(overrides: Partial<PendingStatusRecipient> = {}): PendingStatusRecipient {
	return {
		user_id: 'user-b',
		language: 'sv',
		preferences: {
			quiet_hours_start: '22:00:00',
			quiet_hours_end: '07:00:00',
			time_zone: 'Europe/Stockholm',
			notify_status_changes: 'all'
		},
		subscriptions: [
			{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }
		],
		changes: [
			{
				notices: [notice],
				listing: {
					id: 'listing-1',
					title: null,
					address: 'Testgatan 1',
					area: 'Exempelby',
					rent_sek: 8000,
					rooms: 3
				},
				changed_by_name: 'Sam',
				status: 'saved',
				viewing_at: null,
				answer_by: null,
				before: { status: 'new', viewing_at: null, answer_by: null }
			}
		],
		...overrides
	};
}

/** Just enough of the Supabase client, recording each write. `taken`: the rows this run gets off the queue. */
function fakeAdmin(
	recipients: PendingStatusRecipient[],
	taken = ['status-1'],
	noteRecipients: PendingNoteRecipient[] = [],
	opinionRecipients: PendingOpinionRecipient[] = [],
	ratingRecipients: PendingRatingRecipient[] = [],
	taskRecipients: PendingTaskRecipient[] = []
) {
	const writes: { table: string; op: string; value?: unknown }[] = [];
	const rpc = vi.fn((name: string) =>
		Promise.resolve({
			data:
				name === 'pending_opinion_notices'
					? opinionRecipients
					: name === 'pending_note_notices'
						? noteRecipients
						: name === 'pending_rating_notices'
							? ratingRecipients
							: name === 'pending_move_task_notices'
								? taskRecipients
								: recipients,
			error: null
		})
	);
	const admin = {
		rpc,
		from: (table: string) => ({
			// Two notifications already unread, for the number on the app's icon.
			select: () => ({ eq: () => ({ is: () => Promise.resolve({ count: 2, error: null }) }) }),
			delete: () => ({
				eq: () => ({
					// A question is taken by its home, stage and kind.
					eq: () => ({
						eq: () => ({
							eq: () => ({
								select: () => {
									writes.push({ table, op: 'delete' });
									return Promise.resolve({
										data: taken.map((id) => ({ listing_id: id })),
										error: null
									});
								}
							})
						})
					}),
					in: (_: string, ids: string[]) => {
						writes.push({ table, op: 'delete', value: ids });
						return {
							select: () =>
								Promise.resolve({
									data: taken.map((id) => ({
										status_id: id,
										note_id: id,
										listing_id: id,
										task_id: id
									})),
									error: null
								})
						};
					}
				})
			}),
			insert: (value: unknown) => {
				writes.push({ table, op: 'insert', value });
				return Promise.resolve({ error: null });
			}
		})
	};
	return { admin: admin as unknown as SupabaseClient<Database>, writes, rpc };
}

const sender = (outcome: PushOutcome) => vi.fn<PushSender>(() => Promise.resolve(outcome));
const steps = (writes: { table: string; op: string }[]) =>
	writes.map((write) => `${write.table}.${write.op}`);

describe('sendStatusNotices', () => {
	it('pushes the change, off the queue first, and keeps it in the list', async () => {
		const { admin, writes, rpc } = fakeAdmin([recipient()]);
		const send = sender('sent');
		const result = await sendStatusNotices(admin, send, { listingId: 'listing-1', now: DAY });

		expect(rpc).toHaveBeenCalledWith('pending_status_notices', { p_listing: 'listing-1' });
		expect(result).toMatchObject({ members: 1, sent: 1, held: 0, failed: 0 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Sam sparade en bostad',
			url: '/listings/listing-1',
			unread: 3
		});
		expect(steps(writes)).toEqual(['status_notice.delete', 'notification.insert']);
		expect(writes[1].value).toMatchObject([
			{ user_id: 'user-b', kind: 'status_change', listing_id: 'listing-1' }
		]);
	});

	it('leaves it on the queue during quiet hours', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendStatusNotices(admin, send, { now: NIGHT })).toMatchObject({ held: 1 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('puts it back, as old as it was, when no device received it', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		expect(await sendStatusNotices(admin, sender('failed'), { now: DAY })).toMatchObject({
			sent: 0,
			failed: 1
		});
		expect(steps(writes)).toEqual(['status_notice.delete', 'status_notice.insert']);
		expect(writes[1].value).toEqual([{ ...notice, user_id: 'user-b' }]);
	});

	it('sends nothing another run took', async () => {
		const { admin, writes } = fakeAdmin([recipient()], []);
		const send = sender('sent');
		expect(await sendStatusNotices(admin, send, { now: DAY })).toMatchObject({ sent: 0 });
		expect(send).not.toHaveBeenCalled();
		expect(steps(writes)).toEqual(['status_notice.delete']);
	});

	it('clears a change that was taken back without telling', async () => {
		const back = recipient();
		back.changes[0].status = 'new';
		const { admin, writes } = fakeAdmin([back]);
		const send = sender('sent');
		await sendStatusNotices(admin, send, { now: DAY });
		expect(send).not.toHaveBeenCalled();
		expect(steps(writes)).toEqual(['status_notice.delete']);
	});

	it('clears a save without telling a member who wants only the important ones', async () => {
		const quiet = recipient();
		quiet.preferences.notify_status_changes = 'important';
		const { admin, writes } = fakeAdmin([quiet]);
		const send = sender('sent');
		await sendStatusNotices(admin, send, { now: DAY });
		expect(send).not.toHaveBeenCalled();
		expect(steps(writes)).toEqual(['status_notice.delete']);
	});

	it('only keeps it in the list for a member without push, also at night', async () => {
		const { admin, writes } = fakeAdmin([recipient({ subscriptions: [] })]);
		const send = sender('sent');
		expect(await sendStatusNotices(admin, send, { now: NIGHT })).toMatchObject({
			recorded: 1,
			held: 0
		});
		expect(send).not.toHaveBeenCalled();
		expect(steps(writes)).toEqual(['status_notice.delete', 'notification.insert']);
	});
});

const noteNotice = { note_id: 'note-1', created_at: '2027-01-05T11:59:00Z' };

/** The same made-up member, whose other member wrote a note. */
function noteRecipient(): PendingNoteRecipient {
	const { user_id, language, preferences, subscriptions } = recipient();
	return {
		user_id,
		language,
		preferences,
		subscriptions,
		homes: [
			{
				notices: [{ ...noteNotice, body: 'Frågade om balkongen' }],
				listing: { id: 'listing-1', title: null, address: 'Testgatan 1', area: 'Exempelby' },
				author_name: 'Sam'
			}
		]
	};
}

describe('sendStatusNotices with notes', () => {
	it('pushes the note, opening the home at its notes', async () => {
		const { admin, writes } = fakeAdmin([], ['note-1'], [noteRecipient()]);
		const send = sender('sent');
		expect(await sendStatusNotices(admin, send, { now: DAY })).toMatchObject({ sent: 1 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Sam skrev om Testgatan 1',
			body: '”Frågade om balkongen”',
			url: '/listings/listing-1#note-note-1'
		});
		expect(steps(writes)).toEqual(['note_notice.delete', 'notification.insert']);
		expect(writes[1].value).toMatchObject([
			{ kind: 'note', listing_id: 'listing-1', note_id: 'note-1' }
		]);
	});

	it('holds it during quiet hours and puts it back when no device received it', async () => {
		const night = fakeAdmin([], ['note-1'], [noteRecipient()]);
		expect(await sendStatusNotices(night.admin, sender('sent'), { now: NIGHT })).toMatchObject({
			held: 1
		});
		expect(night.writes).toEqual([]);

		const { admin, writes } = fakeAdmin([], ['note-1'], [noteRecipient()]);
		expect(await sendStatusNotices(admin, sender('failed'), { now: DAY })).toMatchObject({
			failed: 1
		});
		expect(steps(writes)).toEqual(['note_notice.delete', 'note_notice.insert']);
		expect(writes[1].value).toEqual([{ ...noteNotice, user_id: 'user-b' }]);
	});
});

describe('questions and answers about a home', () => {
	const asked: PendingOpinionRecipient = {
		user_id: 'user-b',
		language: 'sv',
		preferences: recipient().preferences,
		subscriptions: recipient().subscriptions,
		items: [
			{
				kind: 'question',
				stage: 'see',
				created_at: '2027-01-05T11:59:00Z',
				listing: recipient().changes[0].listing,
				other_name: 'Sam',
				answer: null,
				words: null
			}
		]
	};

	it('pushes the question and keeps it in the list', async () => {
		const { admin, writes } = fakeAdmin([], ['listing-1'], [], [asked]);
		const send = sender('sent');
		expect(await sendStatusNotices(admin, send, { now: DAY })).toMatchObject({ sent: 1 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Sam undrar: Vad tycker du?',
			url: '/listings/listing-1#question'
		});
		expect(steps(writes)).toEqual(['opinion_notice.delete', 'notification.insert']);
	});

	it('waits for the morning, and puts back what no device received', async () => {
		const night = fakeAdmin([], ['listing-1'], [], [asked]);
		expect(await sendStatusNotices(night.admin, sender('sent'), { now: NIGHT })).toMatchObject({
			held: 1
		});
		expect(night.writes).toEqual([]);
		const { admin, writes } = fakeAdmin([], ['listing-1'], [], [asked]);
		await sendStatusNotices(admin, sender('failed'), { now: DAY });
		expect(writes.at(-1)).toEqual({
			table: 'opinion_notice',
			op: 'insert',
			value: [
				{
					listing_id: 'listing-1',
					stage: 'see',
					kind: 'question',
					created_at: '2027-01-05T11:59:00Z',
					user_id: 'user-b'
				}
			]
		});
	});
});

describe('a home the other member has rated', () => {
	const rated = (notify: 'all' | 'important' | 'off' = 'all'): PendingRatingRecipient => ({
		user_id: 'user-b',
		language: 'sv',
		preferences: { ...recipient().preferences, notify_status_changes: notify },
		subscriptions: recipient().subscriptions,
		items: [
			{
				created_at: '2027-01-05T11:59:00Z',
				listing: recipient().changes[0].listing,
				other_name: 'Sam',
				mine: null
			}
		]
	});

	it('is pushed and kept in the list, unless the member wants nothing of the kind', async () => {
		const { admin, writes } = fakeAdmin([], ['listing-1'], [], [], [rated('important')]);
		const send = sender('sent');
		expect(await sendStatusNotices(admin, send, { now: DAY })).toMatchObject({ sent: 1 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Sam har betygsatt Testgatan 1',
			url: '/listings/listing-1#rating'
		});
		expect(steps(writes)).toEqual(['rating_notice.delete', 'notification.insert']);

		const off = fakeAdmin([], ['listing-1'], [], [], [rated('off')]);
		expect(await sendStatusNotices(off.admin, send, { now: DAY })).toMatchObject({ sent: 0 });
		expect(steps(off.writes)).toEqual(['rating_notice.delete']);
	});

	it('waits for the morning, and is put back when no device received it', async () => {
		const night = fakeAdmin([], ['listing-1'], [], [], [rated()]);
		await sendStatusNotices(night.admin, sender('sent'), { now: NIGHT });
		expect(night.writes).toEqual([]);
		const { admin, writes } = fakeAdmin([], ['listing-1'], [], [], [rated()]);
		await sendStatusNotices(admin, sender('failed'), { now: DAY });
		expect(writes.at(-1)).toEqual({
			table: 'rating_notice',
			op: 'insert',
			value: [{ listing_id: 'listing-1', user_id: 'user-b', created_at: '2027-01-05T11:59:00Z' }]
		});
	});
});

describe('moving tasks the other member has given', () => {
	const given = (notify: 'all' | 'important' | 'off' = 'important'): PendingTaskRecipient => ({
		user_id: 'user-b',
		language: 'sv',
		preferences: { ...recipient().preferences, notify_status_changes: notify },
		subscriptions: recipient().subscriptions,
		items: ['Ring Telia', 'Boka hiss', 'Köp tejp'].map((title, i) => ({
			created_at: '2027-01-05T11:59:00Z',
			given_by: 'user-a',
			other_name: 'Sam',
			listing_id: 'listing-1',
			task: { id: `task-${i}`, kind: 'custom', title, due_on: null, home_of: null, home_name: null }
		}))
	});
	const ids = ['task-0', 'task-1', 'task-2'];
	const admins = (notify?: 'off') => fakeAdmin([], ids, [], [], [], [given(notify)]);

	it('are one notice, however many, and follow the setting', async () => {
		const { admin, rpc, writes } = admins();
		const send = sender('sent');
		const at = { planId: 'plan-1', now: DAY };
		expect(await sendTaskNotices(admin, send, at)).toMatchObject({ sent: 3 });
		expect(rpc).toHaveBeenCalledWith('pending_move_task_notices', { p_plan: 'plan-1' });
		expect(send).toHaveBeenCalledTimes(1);
		expect(send.mock.calls[0][1]).toMatchObject({ title: 'Sam gav dig 3 uppgifter' });
		expect(steps(writes)).toEqual(['move_task_notice.delete', 'notification.insert']);

		const off = admins('off');
		expect(await sendTaskNotices(off.admin, send, at)).toMatchObject({ sent: 0 });
		expect(steps(off.writes)).toEqual(['move_task_notice.delete']);
	});

	it('wait for the morning, and go with the hourly run but not with one home', async () => {
		const night = admins();
		await sendStatusNotices(night.admin, sender('sent'), { now: NIGHT });
		expect(night.writes).toEqual([]);
		const one = admins();
		await sendStatusNotices(one.admin, sender('sent'), { now: DAY, listingId: 'listing-1' });
		expect(one.writes).toEqual([]);
	});

	it('are put back when no device received them', async () => {
		const { admin, writes } = admins();
		await sendStatusNotices(admin, sender('failed'), { now: DAY });
		expect(writes.at(-1)).toMatchObject({ table: 'move_task_notice', op: 'insert' });
		expect(writes.at(-1)!.value).toHaveLength(3);
	});
});
