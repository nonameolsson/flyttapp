import { beforeEach, describe, expect, it, vi } from 'vitest';

const insert = vi.fn<(row: { title: string }) => Promise<{ error: { message: string } | null }>>();
vi.mock('#lib/server/supabase.ts', () => ({
	createAdminClient: () => ({ from: () => ({ insert }) })
}));

const { acceptInvitation, leaveHousehold, notifyHouseholdChange } = await import('./household.ts');

type Member = {
	id: string;
	display_name: string | null;
	language: 'sv' | 'en';
	household_id: string;
};

/** Locals for a made-up member whose leave_household() answers `result`. */
function locals(
	members: Member[],
	result: string | null,
	error: { message: string } | null = null
) {
	const rpc = vi.fn().mockResolvedValue({ data: result, error });
	const supabase = {
		from: () => ({ select: () => Promise.resolve({ data: members, error: null }) }),
		rpc
	};
	return {
		locals: { user: { id: 'user-a' }, supabase } as unknown as App.Locals,
		rpc
	};
}

const SAM: Member = { id: 'user-a', display_name: 'Sam', language: 'sv', household_id: 'h1' };
const ALEX: Member = { id: 'user-b', display_name: 'Alex', language: 'en', household_id: 'h1' };

beforeEach(() => {
	insert.mockReset().mockResolvedValue({ error: null });
});

describe('leaveHousehold', () => {
	it('tells the member who stays, once, in their language', async () => {
		const { locals: l, rpc } = locals([SAM, ALEX], 'left');
		expect(await leaveHousehold(l, false)).toEqual({ ok: true, result: 'left' });
		expect(rpc).toHaveBeenCalledWith('leave_household', { p_delete_household: false });
		expect(insert).toHaveBeenCalledTimes(1);
		expect(insert).toHaveBeenCalledWith({
			user_id: 'user-b',
			kind: 'member_left',
			listing_id: null,
			title: 'Sam left the household',
			body: expect.any(String) as unknown,
			url: '/settings/household'
		});
	});

	it('says “the other member” when the leaver has no name', async () => {
		const { locals: l } = locals([{ ...SAM, display_name: null }, ALEX], 'left');
		await leaveHousehold(l, false);
		expect(insert.mock.calls[0][0].title).toBe('The other member left the household');
	});

	it('notifies no one when the last member deletes the household', async () => {
		const { locals: l } = locals([SAM], 'deleted');
		expect(await leaveHousehold(l, true)).toEqual({ ok: true, result: 'deleted' });
		expect(insert).not.toHaveBeenCalled();
	});

	it('notifies no one when leaving is refused', async () => {
		const { locals: l } = locals([SAM, ALEX], null, { message: 'last_member' });
		const result = await leaveHousehold(l, false);
		expect(result.ok).toBe(false);
		expect(insert).not.toHaveBeenCalled();
	});

	it('still leaves when the notification cannot be saved', async () => {
		insert.mockResolvedValue({ error: { message: 'boom' } });
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { locals: l } = locals([SAM, ALEX], 'left');
		expect(await leaveHousehold(l, false)).toEqual({ ok: true, result: 'left' });
		error.mockRestore();
	});
});

describe('notifyHouseholdChange', () => {
	it('tells the other member, in their language', async () => {
		const { locals: l } = locals([SAM, ALEX], null);
		await notifyHouseholdChange(l, 'town', 'Ystad');
		expect(insert).toHaveBeenCalledTimes(1);
		const row = insert.mock.calls[0][0] as {
			user_id: string;
			kind: string;
			title: string;
			url: string;
		};
		expect(row.user_id).toBe('user-b');
		expect(row.kind).toBe('household_changed');
		expect(row.title).toContain('Ystad');
		expect(row.url).toBe('/search/areas');
	});

	it('tells no one in a household of one', async () => {
		const { locals: l } = locals([SAM], null);
		await notifyHouseholdChange(l, 'name', 'Vårt hem');
		expect(insert).not.toHaveBeenCalled();
	});
});

describe('acceptInvitation', () => {
	const form = new FormData();
	form.set('id', 'invitation');

	/** Who the user sees before and after moving to the new household. */
	function moving(before: Member[], after: Member[], error: { message: string } | null = null) {
		const select = vi
			.fn()
			.mockResolvedValueOnce({ data: before, error: null })
			.mockResolvedValueOnce({ data: after, error: null });
		return {
			user: { id: 'user-a' },
			supabase: {
				from: () => ({ select }),
				rpc: vi.fn().mockResolvedValue({ data: null, error })
			}
		} as unknown as App.Locals;
	}
	const KIM: Member = { id: 'user-c', display_name: 'Kim', language: 'sv', household_id: 'h2' };
	const moved = { ...SAM, household_id: 'h2' };

	it('tells the one who stays and the one who invited', async () => {
		expect(await acceptInvitation(moving([SAM, ALEX], [moved, KIM]), form)).toEqual({ ok: true });
		expect(insert.mock.calls.map(([row]) => row)).toEqual([
			expect.objectContaining({ user_id: 'user-b', kind: 'member_left' }),
			expect.objectContaining({ user_id: 'user-c', title: 'Sam har gått med i hushållet' })
		]);
	});

	it('tells no one when it is refused', async () => {
		const l = moving([SAM], [], { message: 'last_member' });
		expect(await acceptInvitation(l, form)).toMatchObject({ ok: false });
		expect(insert).not.toHaveBeenCalled();
	});
});
