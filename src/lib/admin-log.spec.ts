import { describe, expect, it } from 'vitest';
import {
	actionsByDay,
	adminActionHref,
	adminActionLabel,
	adminActionTarget,
	logPage
} from './admin-log.ts';
import { m } from '#lib/paraglide/messages.js';
import type { AdminAction } from '#lib/supabase/database.types.ts';

const row = (fields: Partial<AdminAction>): AdminAction => ({
	id: '1',
	created_at: '2026-12-21T12:00:00Z',
	action: 'remove_household',
	admin_name: 'Kim',
	target_id: '00000000-0000-0000-0000-000000000001',
	target_name: null,
	household_name: null,
	details: {},
	...fields
});
const sourceName = (source: string) => `source ${source}`;

describe('adminActionLabel', () => {
	it('says which way the AI switch went', () => {
		expect(adminActionLabel(row({ action: 'set_ai_enabled', details: { enabled: true } }))).toBe(
			m.admin_log_ai_on()
		);
		expect(adminActionLabel(row({ action: 'set_ai_enabled', details: { enabled: false } }))).toBe(
			m.admin_log_ai_off()
		);
	});

	it('names a corrected listing and links to it', () => {
		const corrected = row({ action: 'correct_listing', target_name: 'Exempelgatan 1' });
		expect(adminActionLabel(corrected)).toBe(m.admin_log_correct_listing());
		expect(adminActionHref(corrected)).toContain(`/admin/listings?q=${corrected.target_id}`);
	});

	it('falls back to the raw name for an action it does not know', () => {
		expect(adminActionLabel(row({ action: 'new_thing' as AdminAction['action'] }))).toBe(
			'new_thing'
		);
	});
});

describe('adminActionTarget', () => {
	it('names the target, with the household for a search area', () => {
		expect(
			adminActionTarget(
				row({ action: 'add_search_area', target_name: 'Ystad', household_name: 'Test' }),
				sourceName
			)
		).toBe(`Ystad ${m.admin_log_in_household({ household: 'Test' })}`);
	});

	it('says when a target is gone, unless the action removed it', () => {
		expect(adminActionTarget(row({}), sourceName)).toBeNull();
		expect(adminActionTarget(row({ action: 'create_household' }), sourceName)).toBe(
			`(${m.admin_log_gone()})`
		);
		expect(
			adminActionTarget(row({ action: 'remove_search_area', household_name: 'Test' }), sourceName)
		).toBe(m.admin_log_in_household({ household: 'Test' }));
	});

	it('names a removed landlord by its id', () => {
		expect(
			adminActionTarget(row({ action: 'remove_landlord', target_id: 'gamla_hus' }), sourceName)
		).toBe('Gamla hus');
	});

	it('names sources through the page and has no target for the AI switch', () => {
		expect(adminActionTarget(row({ action: 'pause_source', target_id: 'qasa' }), sourceName)).toBe(
			'source qasa'
		);
		expect(
			adminActionTarget(row({ action: 'set_ai_enabled', target_id: null }), sourceName)
		).toBeNull();
	});
});

describe('adminActionHref', () => {
	const id = '00000000-0000-0000-0000-000000000001';

	it('leads to what is still there', () => {
		expect(adminActionHref(row({ action: 'create_household', target_name: 'Test' }))).toBe(
			`/admin/households#household-${id}`
		);
		expect(
			adminActionHref(row({ action: 'update_landlord', target_id: 'ab', target_name: 'AB' }))
		).toBe('/admin/landlords#landlord-ab');
		expect(adminActionHref(row({ action: 'remove_listing', target_name: 'Trea' }))).toBe(
			`/admin/listings?q=${id}`
		);
	});

	it('leads to the household for a removed search area', () => {
		const removed = row({
			action: 'remove_search_area',
			household_name: 'Test',
			details: { household_id: 'h1' }
		});
		expect(adminActionHref(removed)).toBe('/admin/households#household-h1');
	});

	it('has no link when the target is gone or has no page', () => {
		expect(adminActionHref(row({}))).toBeNull();
		expect(adminActionHref(row({ action: 'remove_landlord', target_id: 'ab' }))).toBeNull();
		expect(
			adminActionHref(row({ action: 'decline_landlord_suggestion', target_name: 'AB' }))
		).toBeNull();
	});
});

describe('logPage', () => {
	it('reads the page and falls back to the first', () => {
		expect(logPage('3')).toBe(3);
		for (const odd of [null, '', '0', '-1', '1.5', 'x', '99999']) expect(logPage(odd)).toBe(1);
	});
});

describe('actionsByDay', () => {
	it('groups by the Swedish day', () => {
		const days = actionsByDay([
			row({ id: 'c', created_at: '2026-12-21T12:00:00Z' }),
			row({ id: 'b', created_at: '2026-12-20T23:30:00Z' }),
			row({ id: 'a', created_at: '2026-12-20T22:30:00Z' })
		]);
		expect(days.map(({ day, actions }) => [day, actions.map((a) => a.id)])).toEqual([
			['2026-12-21', ['c', 'b']],
			['2026-12-20', ['a']]
		]);
	});
});
