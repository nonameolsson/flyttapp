import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted((): { SUPABASE_SECRET_KEY?: string } => ({
	SUPABASE_SECRET_KEY: 'test-key'
}));
vi.mock('$app/env/private', () => env);

type Sent = { error: { code: string; message: string } | null };
const inviteUserByEmail =
	vi.fn<(email: string, options: { redirectTo: string }) => Promise<Sent>>();
const deleteUser = vi.fn<(id: string) => Promise<{ error: { message: string } | null }>>();
const insert = vi.fn<(row: object) => Promise<{ error: null }>>();
vi.mock('#lib/server/supabase.ts', () => ({
	createAdminClient: () => ({
		auth: { admin: { inviteUserByEmail, deleteUser } },
		from: () => ({ ...one({ id: 'invited', language: 'en' }), insert })
	})
}));

/** A query that ends in one row. */
const one = (row: object) => {
	const single = () => Promise.resolve({ data: row, error: null });
	return { select: () => ({ single, eq: () => ({ single }) }) };
};

const { inviteMember, resendInvitation, withdrawInvitation } = await import('./invite.ts');
const { m } = await import('#lib/paraglide/messages.js');

const EMAIL = 'alex@example.com';
const ORIGIN = 'https://app.example.com';

/** Locals whose invite_household_member() answers `result`; `cancel` is the invitation's removal. */
function locals(result: 'joined' | 'invited') {
	const cancel = vi.fn().mockResolvedValue({ error: null });
	const supabase = {
		rpc: vi.fn().mockResolvedValue({ data: result, error: null }),
		from: () => ({ delete: () => ({ eq: () => ({ is: cancel }) }) })
	};
	return { locals: { supabase } as unknown as App.Locals, cancel };
}

/** Locals of Sam, in the household Hemma, whose invite_household_member() answers `result`. */
const member = (result: 'joined' | 'asked') =>
	({
		user: { id: 'me' },
		supabase: {
			rpc: vi.fn().mockResolvedValue({ data: result, error: null }),
			from: (table: string) =>
				one(table === 'household' ? { name: 'Hemma' } : { display_name: 'Sam' })
		}
	}) as unknown as App.Locals;

const LIMIT = { code: 'over_email_send_rate_limit', message: 'too many' };

beforeEach(() => {
	env.SUPABASE_SECRET_KEY = 'test-key';
	inviteUserByEmail.mockReset().mockResolvedValue({ error: null });
	deleteUser.mockReset().mockResolvedValue({ error: null });
	insert.mockReset().mockResolvedValue({ error: null });
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('inviteMember, for an address with an account', () => {
	it('emails someone who has never signed in', async () => {
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toEqual({
			ok: true,
			email: EMAIL,
			message: m.household_member_joined_emailed({ email: EMAIL })
		});
		expect(inviteUserByEmail).toHaveBeenCalledWith(EMAIL, {
			redirectTo: `${ORIGIN}/auth/confirm`
		});
	});

	it('tells someone who uses the app there, in their language, instead of by email', async () => {
		inviteUserByEmail.mockResolvedValue({ error: { code: 'email_exists', message: 'exists' } });
		expect(await inviteMember(member('joined'), EMAIL, ORIGIN)).toEqual({
			ok: true,
			email: EMAIL,
			message: m.household_member_joined({ email: EMAIL })
		});
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				user_id: 'invited',
				title: m.added_title({ name: 'Sam', household: 'Hemma' }, { locale: 'en' })
			})
		);
	});

	it('keeps them in the household and says so when the email fails', async () => {
		const failed = {
			ok: true,
			email: EMAIL,
			emailFailed: true,
			message: m.household_member_joined_email_failed({ email: EMAIL })
		};
		inviteUserByEmail.mockResolvedValue({ error: { code: 'unexpected', message: 'no' } });
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toEqual(failed);
		env.SUPABASE_SECRET_KEY = undefined;
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toEqual(failed);
	});

	it('says to wait when the hourly limit of emails is reached', async () => {
		inviteUserByEmail.mockResolvedValue({ error: LIMIT });
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toMatchObject({
			emailFailed: true,
			message: m.household_member_joined_email_limit({ email: EMAIL })
		});
		expect(await inviteMember(locals('invited').locals, EMAIL, ORIGIN)).toMatchObject({
			ok: false,
			message: m.error_invite_email_limit()
		});
	});
});

describe('inviteMember, for a new address', () => {
	it('sends the invitation', async () => {
		const { locals: l, cancel } = locals('invited');
		expect(await inviteMember(l, EMAIL, ORIGIN)).toEqual({
			ok: true,
			email: EMAIL,
			message: m.household_invite_sent({ email: EMAIL })
		});
		expect(cancel).not.toHaveBeenCalled();
	});

	it('takes the invitation back when the email fails', async () => {
		inviteUserByEmail.mockResolvedValue({ error: { code: 'unexpected', message: 'no' } });
		const { locals: l, cancel } = locals('invited');
		expect(await inviteMember(l, EMAIL, ORIGIN)).toMatchObject({ ok: false, status: 502 });
		expect(cancel).toHaveBeenCalledOnce();
	});
});

describe('inviteMember, for someone with a household of their own', () => {
	it('asks them in the app, in their language, and sends no email', async () => {
		expect(await inviteMember(member('asked'), EMAIL, ORIGIN)).toEqual({
			ok: true,
			email: EMAIL,
			message: m.household_invite_asked({ email: EMAIL })
		});
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				user_id: 'invited',
				title: m.invitation_title({ name: 'Sam', household: 'Hemma' }, { locale: 'en' }),
				url: '/settings/household'
			})
		);
		expect(inviteUserByEmail).not.toHaveBeenCalled();
	});
});

describe('a member who has not signed in yet', () => {
	function waiting(ids: string[]) {
		const rpc = vi.fn((name: string) =>
			Promise.resolve({
				data: name === 'household_waiting_members' ? ids.map((user_id) => ({ user_id })) : null,
				error: null
			})
		);
		return {
			rpc,
			locals: { supabase: { rpc, from: () => one({ email: EMAIL }) } } as unknown as App.Locals
		};
	}

	it('gets the email again', async () => {
		expect(await resendInvitation(waiting(['new']).locals, 'new', ORIGIN)).toEqual({
			ok: true,
			email: EMAIL,
			message: m.household_invite_sent({ email: EMAIL })
		});
		expect(inviteUserByEmail).toHaveBeenCalledOnce();
	});

	it('is taken out, and the unused account is deleted, on a withdrawal', async () => {
		const { locals: l, rpc } = waiting(['new']);
		expect(await withdrawInvitation(l, 'new')).toMatchObject({ ok: true });
		expect(rpc).toHaveBeenCalledWith('remove_household_member', { p_user_id: 'new' });
		expect(deleteUser).toHaveBeenCalledWith('new');
	});

	it('never touches the account of someone who has signed in', async () => {
		const { locals: l, rpc } = waiting([]);
		expect(await withdrawInvitation(l, 'used')).toMatchObject({ ok: false, status: 404 });
		expect(await resendInvitation(l, 'used', ORIGIN)).toMatchObject({ ok: false, status: 404 });
		expect(rpc).not.toHaveBeenCalledWith('remove_household_member', expect.anything());
		expect(deleteUser).not.toHaveBeenCalled();
		expect(inviteUserByEmail).not.toHaveBeenCalled();
	});
});
