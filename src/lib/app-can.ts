import { resolve } from '$app/paths';
import type { AnswerRow } from '#lib/answer-rows.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * What the app can do (spec 7.13): the page under Vi that stands in for a tour.
 * Each line opens the thing itself, on the household's own home where it needs
 * one. A line that has nowhere to go yet says what it will do, without a link.
 * Like the public page (spec 7.22) it is true, not complete: a new feature
 * replaces or joins a line, and a group has at most six.
 */
export type CanWhere = {
	/** A home to open the lines about one home on: the one furthest along, else the newest. */
	home: {
		id: string;
		name: string;
		plan: boolean;
		/** Saved or further on: its landlord may have answered. */
		contacted: boolean;
		/** The check before signing is on its page. */
		signing: boolean;
	} | null;
	/** The signed home that Flytten is about, and whether its plan is made. */
	move: { id: string; planned: boolean } | null;
	/** Whether AI answers at all. */
	ai: boolean;
};

export type CanGroup = { title: string; lead: string; rows: AnswerRow[] };

export function appCan({ home, move, ai }: CanWhere): CanGroup[] {
	const homePage = home ? resolve('/(app)/listings/[id]', { id: home.id }) : undefined;
	const onHome = (hash: string) => homePage && `${homePage}${hash}`;
	const id = move?.planned ? move.id : undefined;

	const find: CanGroup = {
		title: m.can_find_title(),
		lead: '',
		rows: [
			{
				href: resolve('/(app)/search'),
				label: m.search_nav_wishes(),
				icon: 'search',
				answer: ai ? m.can_wishes_ai() : m.can_wishes()
			},
			{
				href: resolve('/(app)/search/areas'),
				label: m.search_nav_areas(),
				icon: 'home',
				answer: m.can_areas()
			},
			{
				href: `${resolve('/(app)')}?layout=map`,
				label: m.can_map_label(),
				icon: 'pin',
				answer: m.can_map()
			},
			{
				href: resolve('/(app)/listings/new'),
				label: m.can_own_label(),
				icon: 'document',
				answer: ai ? m.can_own_ai() : m.can_own()
			},
			{
				href: resolve('/(app)/search/queues'),
				label: m.search_nav_queues(),
				icon: 'clock',
				answer: m.can_queues()
			}
		]
	};

	const choose: CanGroup = {
		title: m.can_choose_title(),
		lead: '',
		rows: [
			{ href: onHome('#money'), label: m.can_cost_label(), icon: 'money', answer: m.can_cost() },
			{
				href: resolve('/(app)/search/places'),
				label: m.can_travel_label(),
				icon: 'pin',
				answer: m.can_travel()
			},
			{
				href: home?.plan
					? resolve('/(app)/listings/[id]/furniture', { id: home.id })
					: resolve('/(app)/us/furniture'),
				label: m.furniture_title(),
				icon: 'sofa',
				answer: m.can_furniture()
			},
			{
				href: `${resolve('/(app)/ongoing')}?compare=`,
				label: m.can_compare_label(),
				icon: 'eye',
				answer: m.can_compare()
			},
			...(ai
				? [
						{
							href: resolve('/(app)/listings/ask'),
							label: m.ask_title(),
							icon: 'news' as const,
							answer: m.can_ask()
						}
					]
				: []),
			{ href: onHome('#share'), label: m.can_share_label(), icon: 'link', answer: m.can_share() }
		]
	};

	const apply: CanGroup = {
		title: m.can_apply_title(),
		lead: '',
		rows: [
			{
				href: resolve('/(app)/finances'),
				label: m.finances_nav_about(),
				icon: 'person-card',
				answer: m.can_about()
			},
			{
				href: resolve('/(app)/finances/summary'),
				label: m.finances_nav_application(),
				icon: 'document',
				answer: m.can_summary()
			},
			{
				href: onHome('#letter'),
				label: m.can_letter_label(),
				icon: 'person',
				answer: ai ? m.can_letter_ai() : m.can_letter()
			},
			{
				href: resolve('/(app)/finances/autofill'),
				label: m.can_autofill_label(),
				icon: 'phone',
				answer: m.can_autofill()
			},
			...(ai
				? [
						{
							href: home?.contacted ? onHome('#reply') : undefined,
							label: m.can_reply_label(),
							icon: 'news' as const,
							answer: m.can_reply()
						}
					]
				: [])
		]
	};

	const visit: CanGroup = {
		title: m.can_visit_title(),
		lead: '',
		rows: [
			{
				href: home ? resolve('/(app)/listings/[id]/viewing', { id: home.id }) : undefined,
				label: m.can_viewing_label(),
				icon: 'eye',
				answer: m.can_viewing()
			},
			{
				href: home?.signing ? onHome('#check') : undefined,
				label: m.can_sign_label(),
				icon: 'shield',
				answer: m.can_sign()
			}
		]
	};

	const moving: CanGroup = {
		title: m.can_move_title(),
		lead: id ? '' : move ? m.can_move_lead_plan() : m.can_move_lead_none(),
		rows: [
			{
				href: move ? resolve('/(app)/move') : undefined,
				label: m.can_plan_label(),
				icon: 'calendar',
				answer: m.can_plan()
			},
			{
				href: id && resolve('/(app)/listings/[id]/move/boxes', { id }),
				label: m.boxes_title(),
				icon: 'boxes',
				answer: m.can_boxes()
			},
			{
				href: id && resolve('/(app)/listings/[id]/move/lists', { id }),
				label: m.lists_title(),
				icon: 'bag',
				answer: m.can_lists()
			},
			{
				href: id && resolve('/(app)/listings/[id]/move/helpers', { id }),
				label: m.helpers_title(),
				icon: 'helper',
				answer: m.can_helpers()
			},
			{
				href: move ? resolve('/(app)/listings/[id]/move/inspection', { id: move.id }) : undefined,
				label: m.inspection_title(),
				icon: 'key',
				answer: m.can_inspection()
			}
		]
	};

	// Once a home is signed, the move is what they are in the middle of.
	return move ? [moving, find, choose, apply, visit] : [find, choose, apply, visit, moving];
}
