import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	Database,
	PendingAddressNotice,
	PendingCostNames,
	PendingHelperAnswers,
	PendingMoveEve,
	PendingMoveWeather,
	PendingPhotoNotice
} from '#lib/supabase/database.types.ts';
import { sendHelperAnswers } from './helper-answers.ts';
import type { PushOutcome, PushSender } from './push.ts';

// 13:07 in Stockholm: outside quiet hours.
const DAY = new Date('2027-01-13T12:07:00Z');
// A forecast a day old would not count.
beforeEach(
	() => void vi.useFakeTimers({ now: new Date('2027-01-13T12:07:00Z'), toFake: ['Date'] })
);
afterEach(() => void vi.useRealTimers());
const NIGHT = new Date('2027-01-13T22:07:00Z');
const UNTIL = '2027-01-13T11:59:00+00:00';

/** A made-up member with one device and one answer to hear of. */
const recipient = (values: Partial<PendingHelperAnswers> = {}): PendingHelperAnswers => ({
	user_id: 'user-a',
	language: 'sv',
	preferences: {
		quiet_hours_start: '22:00:00',
		quiet_hours_end: '07:00:00',
		time_zone: 'Europe/Stockholm'
	},
	subscriptions: [{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }],
	plan_id: 'plan-1',
	listing_id: 'home-1',
	told_until: null,
	until: UNTIL,
	answers: [
		{
			name: 'Kim',
			declined: false,
			jobs: [],
			jobs_only: false,
			jobs_new: false,
			bring_new: false,
			things: [],
			own: null,
			items: [],
			parts: [{ kind: 'out', name: null, starts_at: null, ends_at: null, stay: null }]
		}
	],
	...values
});

/** Just enough of the Supabase client, recording each write. */
function fakeAdmin(
	recipients: PendingHelperAnswers[],
	pruneError: string | null = null,
	addresses: PendingAddressNotice[] = [],
	eves: PendingMoveEve[] = [],
	weathers: PendingMoveWeather[] = [],
	photos: PendingPhotoNotice[] = [],
	costNames: PendingCostNames[] = []
) {
	const writes: { table: string; op: string; value?: unknown }[] = [];
	const wrote = (table: string, op: string, value?: unknown) => {
		writes.push({ table, op, value });
		return Promise.resolve({ error: null });
	};
	const admin = {
		rpc: (name: string) =>
			Promise.resolve(
				name === 'prune_move_helpers'
					? { data: 2, error: pruneError && { message: pruneError } }
					: name === 'prune_move_photos'
						? { data: 3, error: null }
						: {
								data:
									{
										pending_address_notices: addresses,
										pending_move_eves: eves,
										pending_move_lates: [],
										pending_move_weather: weathers,
										pending_photo_notices: photos,
										pending_cost_names: costNames
									}[name] ?? recipients,
								error: null
							}
			),
		from: (table: string) => ({
			select: () => ({ eq: () => ({ is: () => Promise.resolve({ count: 0, error: null }) }) }),
			upsert: (value: unknown) => wrote(table, 'upsert', value),
			insert: (value: unknown) => wrote(table, 'insert', value),
			update: (value: unknown) => ({ match: () => wrote(table, 'update', value) }),
			delete: () => ({ match: () => wrote(table, 'delete'), in: () => wrote(table, 'delete') })
		})
	};
	return { admin: admin as unknown as SupabaseClient<Database>, writes };
}
const sender = (outcome: PushOutcome) => vi.fn<PushSender>(() => Promise.resolve(outcome));
const notices = (writes: { table: string }[]) =>
	writes.filter(({ table }) => table === 'move_helper_notice');

describe('sendHelperAnswers', () => {
	it('tells a member once, and keeps it in the in-app list', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendHelperAnswers(admin, send, DAY)).toMatchObject({
			members: 1,
			sent: 1,
			pruned: 2
		});
		expect(send.mock.calls[0][1]).toMatchObject({ title: 'Kim kommer och hjälper till' });
		expect(notices(writes)).toEqual([
			{
				table: 'move_helper_notice',
				op: 'upsert',
				value: { plan_id: 'plan-1', user_id: 'user-a', told_until: UNTIL }
			}
		]);
		expect(writes.some(({ table, op }) => table === 'notification' && op === 'insert')).toBe(true);
	});

	it('waits for the morning, unless no device would sound', async () => {
		const held = fakeAdmin([recipient()]);
		expect(await sendHelperAnswers(held.admin, sender('sent'), NIGHT)).toMatchObject({ held: 1 });
		expect(held.writes).toEqual([]);
		const quiet = fakeAdmin([recipient({ subscriptions: [] })]);
		expect(await sendHelperAnswers(quiet.admin, sender('sent'), NIGHT)).toMatchObject({
			recorded: 1
		});
	});

	it('is tried again when no device received it', async () => {
		const first = fakeAdmin([recipient()]);
		expect(await sendHelperAnswers(first.admin, sender('failed'), DAY)).toMatchObject({
			failed: 1
		});
		expect(notices(first.writes).at(-1)).toMatchObject({ op: 'delete' });
		const later = fakeAdmin([recipient({ told_until: '2027-01-12T10:00:00+00:00' })]);
		await sendHelperAnswers(later.admin, sender('failed'), DAY);
		expect(notices(later.writes).at(-1)).toMatchObject({
			op: 'update',
			value: { told_until: '2027-01-12T10:00:00+00:00' }
		});
	});

	it('says so when the names could not be deleted, and still tells', async () => {
		const { admin } = fakeAdmin([recipient()], 'made up');
		const result = await sendHelperAnswers(admin, sender('sent'), DAY);
		expect(result.sent).toBe(1);
		expect(result.error).toContain('made up');
	});

	it('tells once that the name of a friend who is owed money goes', async () => {
		const { answers, told_until, until, ...member } = recipient();
		void [answers, told_until, until];
		const { admin, writes } = fakeAdmin(
			[],
			null,
			[],
			[],
			[],
			[],
			[{ ...member, told: null, day: '2027-02-01', friends: [{ name: 'Kim', amount: 240 }] }]
		);
		expect(await sendHelperAnswers(admin, sender('sent'), DAY)).toMatchObject({ costNames: 1 });
		expect(writes[0]).toMatchObject({ table: 'move_cost_notice', value: { day: '2027-02-01' } });
	});

	it('tells once that photos wait, and says how many were deleted', async () => {
		const { user_id, language, preferences, subscriptions, plan_id, listing_id } = recipient();
		const due: PendingPhotoNotice = {
			...{ user_id, language, preferences, subscriptions, plan_id, listing_id },
			told: null,
			day: '2027-01-17',
			count: 12
		};
		const { admin, writes } = fakeAdmin([], undefined, [], [], [], [due]);
		const send = sender('sent');
		expect(await sendHelperAnswers(admin, send, DAY)).toMatchObject({ photos: 1, prunedPhotos: 3 });
		expect(send.mock.calls[0][1]).toMatchObject({ title: '12 bilder från vännerna' });
		expect(writes).toContainEqual({
			table: 'move_photo_notice',
			op: 'upsert',
			value: { plan_id, user_id, day: '2027-01-17' }
		});
	});

	it('tells once that the addresses show, and again only if no device received it', async () => {
		const { user_id, language, preferences, subscriptions, plan_id, listing_id } = recipient();
		const due: PendingAddressNotice = {
			user_id,
			language,
			preferences,
			subscriptions,
			plan_id,
			listing_id,
			told: null,
			shown_on: '2027-01-13',
			to: 'coming'
		};
		const told = (writes: { table: string }[]) =>
			writes.filter(({ table }) => table === 'move_address_notice');
		const first = fakeAdmin([], null, [due]);
		const send = sender('sent');
		expect(await sendHelperAnswers(first.admin, send, DAY)).toMatchObject({ addresses: 1 });
		expect(send.mock.calls[0][1]).toMatchObject({ title: 'Nu visas adresserna på inbjudan' });
		expect(told(first.writes)).toMatchObject([
			{ op: 'upsert', value: { plan_id, user_id, shown_on: '2027-01-13' } }
		]);

		const held = fakeAdmin([], null, [due]);
		expect(await sendHelperAnswers(held.admin, sender('sent'), NIGHT)).toMatchObject({
			held: 1,
			addresses: 0
		});
		expect(held.writes).toEqual([]);

		const lost = fakeAdmin([], null, [due]);
		expect(await sendHelperAnswers(lost.admin, sender('failed'), DAY)).toMatchObject({ failed: 1 });
		expect(told(lost.writes).at(-1)).toMatchObject({ op: 'delete' });
	});

	it('tells each member once, the evening before, to remind the friends', async () => {
		const { user_id, language, preferences, subscriptions, plan_id, listing_id } = recipient();
		const due: PendingMoveEve = {
			user_id,
			language,
			preferences,
			subscriptions,
			plan_id,
			listing_id,
			told: '2027-01-07',
			day: '2027-01-14',
			coming: 3,
			unsaid: 0
		};
		const told = (writes: { table: string }[]) =>
			writes.filter(({ table }) => table === 'move_eve_notice');
		const first = fakeAdmin([], null, [], [due]);
		const send = sender('sent');
		expect(await sendHelperAnswers(first.admin, send, DAY)).toMatchObject({
			eves: 1,
			addresses: 0
		});
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'I morgon kommer vännerna och hjälper till',
			url: '/listings/home-1/move/helpers?message=reminder#messages-title'
		});
		expect(told(first.writes)).toMatchObject([
			{ op: 'upsert', value: { plan_id, user_id, day: '2027-01-14' } }
		]);
		const moved = sender('sent');
		await sendHelperAnswers(
			fakeAdmin([], null, [], [{ ...due, coming: 0, unsaid: 2 }]).admin,
			moved,
			DAY
		);
		expect(moved.mock.calls[0][1]).toMatchObject({
			title: 'I morgon behöver ni hjälp',
			url: '/listings/home-1/move/helpers?message=change#messages-title'
		});
		const lost = fakeAdmin([], null, [], [due]);
		expect(await sendHelperAnswers(lost.admin, sender('failed'), DAY)).toMatchObject({ failed: 1 });
		expect(told(lost.writes).at(-1)).toMatchObject({ op: 'update', value: { day: '2027-01-07' } });
	});

	it('tells of the weather two days before, and only when there is a clear risk', async () => {
		const weather = (chance: number): PendingMoveWeather => {
			const { user_id, language, preferences, subscriptions, plan_id, listing_id } = recipient();
			const hours = [{ from: 7, to: 13, temp: 6, chance, frozen: 0, gust: 5 }];
			return {
				...{ user_id, language, preferences, subscriptions, plan_id, listing_id },
				told: null,
				day: '2027-01-15',
				friends: true,
				parts: [
					{
						kind: 'out',
						name: null,
						day: '2027-01-15',
						starts_at: '09:00',
						ends_at: '12:00',
						forecast: { town: 'Exempelstad', made_at: '2027-01-13T11:00:00Z', hours }
					}
				]
			};
		};
		const calm = fakeAdmin([], null, [], [], [weather(20)]);
		expect(await sendHelperAnswers(calm.admin, null, DAY)).toMatchObject({ weathers: 0 });
		expect(calm.writes.filter(({ table }) => table === 'move_weather_notice')).toEqual([]);

		const wet = fakeAdmin([], null, [], [], [weather(80)]);
		const send = sender('sent');
		expect(await sendHelperAnswers(wet.admin, send, DAY)).toMatchObject({ weathers: 1 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Det kan bli regn när ni flyttar',
			body: 'Flytta ut, 15 januari: 80\u00a0%\u00a0risk för regn. Ett meddelande till vännerna är klart att skicka.',
			url: '/listings/home-1/move/helpers?message=weather#messages-title'
		});
		expect(wet.writes).toContainEqual({
			table: 'move_weather_notice',
			op: 'upsert',
			value: { plan_id: 'plan-1', user_id: 'user-a', day: '2027-01-15' }
		});

		// Each risk in the title has its place in the text.
		const both = weather(80);
		const [out] = both.parts;
		const hours = [{ from: 7, to: 20, temp: 6, chance: 0, frozen: null, gust: 18 }];
		both.parts.push({ ...out, kind: 'in', forecast: { ...out.forecast, hours } });
		const again = sender('sent');
		await sendHelperAnswers(fakeAdmin([], null, [], [], [both]).admin, again, DAY);
		expect(again.mock.calls[0][1]).toMatchObject({
			title: 'Det kan bli regn och hårda vindbyar när ni flyttar'
		});
		expect(again.mock.calls[0][1].body).toContain(
			'Flytta in, 15 januari: byar upp till 18\u00a0m/s.'
		);
	});
});
