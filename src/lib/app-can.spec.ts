import { describe, expect, it } from 'vitest';
import { appCan, type CanWhere } from './app-can.ts';
import { m } from './paraglide/messages.js';

const HOME = { id: 'h', name: 'Exempelgatan 3', plan: false, contacted: true, signing: true };
const nothing: CanWhere = { home: null, move: null, ai: true };
const rows = (where: CanWhere) => appCan(where).flatMap((group) => group.rows);

describe('appCan', () => {
	it('links only what there is somewhere to open', () => {
		const closed = rows(nothing).filter((row) => !row.href);
		expect(closed.map((row) => row.label)).toEqual([
			m.can_cost_label(),
			m.can_share_label(),
			m.can_letter_label(),
			m.can_reply_label(),
			m.can_viewing_label(),
			m.can_sign_label(),
			m.can_plan_label(),
			m.boxes_title(),
			m.lists_title(),
			m.helpers_title(),
			m.inspection_title()
		]);
		const all = { home: HOME, move: { id: 's', planned: true }, ai: true };
		expect(rows(all).every((row) => row.href)).toBe(true);
	});

	it('opens the furniture on the home’s plan when it has one', () => {
		const furniture = (plan: boolean) =>
			rows({ ...nothing, home: { ...HOME, plan } }).find((row) => row.icon === 'sofa')?.href;
		expect(furniture(true)).toBe('/listings/h/furniture');
		expect(furniture(false)).toBe('/us/furniture');
	});

	it('puts the move first once a home is signed', () => {
		expect(appCan(nothing).at(-1)?.title).toBe(m.can_move_title());
		expect(appCan({ ...nothing, move: { id: 's', planned: false } })[0].title).toBe(
			m.can_move_title()
		);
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
