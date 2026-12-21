import { describe, expect, it } from 'vitest';
import { adminActionLabel, adminActionTarget } from './admin-log.ts';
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
		).toBe('Ystad · Test');
	});

	it('says when a target is gone, unless the action removed it', () => {
		expect(adminActionTarget(row({}), sourceName)).toBeNull();
		expect(adminActionTarget(row({ action: 'create_household' }), sourceName)).toBe(
			`(${m.admin_log_gone()})`
		);
		expect(
			adminActionTarget(row({ action: 'remove_search_area', household_name: 'Test' }), sourceName)
		).toBe('Test');
	});

	it('names a removed landlord by its id', () => {
		expect(
			adminActionTarget(row({ action: 'remove_landlord', target_id: 'bostad-ab' }), sourceName)
		).toBe('bostad-ab');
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
