import { describe, expect, it } from 'vitest';
import { appCan, type CanWhere } from './app-can.ts';
import { m } from './paraglide/messages.js';

const HOME = { id: 'h', name: 'Exempelgatan 3', plan: false, contacted: true };
const CHECK = { id: 'h', name: HOME.name };
const nothing: CanWhere = { home: null, check: null, several: false, move: null, ai: true };
const rows = (where: CanWhere) => appCan(where).flatMap((group) => group.rows);

describe('appCan', () => {
	it('links only what there is somewhere to open', () => {
		const closed = rows(nothing).filter((row) => !row.href);
		expect(closed.map((row) => row.label)).toEqual([
			m.can_cost_label(),
			m.can_compare_label(),
			m.can_share_label(),
			m.message_title(),
			m.can_reply_label(),
			m.can_viewing_label(),
			m.signing_title(),
			m.can_plan_label(),
			m.day_title(),
			m.boxes_title(),
			m.lists_title(),
			m.helpers_title(),
			m.inspection_title()
		]);
		const all = {
			home: HOME,
			check: CHECK,
			several: true,
			move: { id: 's', name: 'Provvägen 1', planned: true },
			ai: true
		};
		expect(rows(all).every((row) => row.href)).toBe(true);
	});

	it('says when each line that opens nothing will, on the line or for its group', () => {
		for (const group of appCan(nothing))
			for (const row of group.rows) if (!row.href) expect(row.later ?? group.lead).not.toBe('');
	});

	it('names the home of the check when it is another one', () => {
		const check = (id: string) =>
			rows({ ...nothing, home: HOME, check: { id, name: 'Provvägen 1' } }).find(
				(row) => row.label === m.signing_title()
			);
		expect(check('h')?.answer).not.toContain('Provvägen 1');
		expect(check('x')?.answer).toContain('Provvägen 1');
		expect(check('x')?.href).toBe('/listings/x#check');
	});

	it('opens the furniture on the home’s plan when it has one', () => {
		const furniture = (plan: boolean) =>
			rows({ ...nothing, home: { ...HOME, plan } }).find((row) => row.icon === 'sofa')?.href;
		expect(furniture(true)).toBe('/listings/h/furniture');
		expect(furniture(false)).toBe('/us/furniture');
	});

	it('puts the move first once a home is signed', () => {
		expect(appCan(nothing).at(-1)?.title).toBe(m.can_move_title());
		expect(
			appCan({ ...nothing, move: { id: 's', name: 'Provvägen 1', planned: false } })[0].title
		).toBe(m.can_move_title());
	});

	it('promises nothing that needs AI when it is off', () => {
		const off = { ...nothing, home: HOME, ai: false };
		expect(rows(off).map((row) => row.label)).not.toContain(m.ask_title());
		expect(rows(off).some((row) => /\bAI\b/.test(row.answer))).toBe(false);
	});

	it('has at most six lines in a group', () => {
		for (const { rows } of appCan(nothing)) expect(rows.length).toBeLessThanOrEqual(6);
	});
});
