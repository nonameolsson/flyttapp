import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted((): { SUPABASE_SECRET_KEY?: string } => ({
	SUPABASE_SECRET_KEY: 'test-key'
}));
vi.mock('$app/env/private', () => env);

type Sent = { error: { code: string; message: string } | null };
const inviteUserByEmail =
	vi.fn<(email: string, options: { redirectTo: string }) => Promise<Sent>>();
vi.mock('#lib/server/supabase.ts', () => ({
	createAdminClient: () => ({ auth: { admin: { inviteUserByEmail } } })
}));

const { inviteMember } = await import('./invite.ts');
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

beforeEach(() => {
	env.SUPABASE_SECRET_KEY = 'test-key';
	inviteUserByEmail.mockReset().mockResolvedValue({ error: null });
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('inviteMember, for an address with an account', () => {
	it('emails someone who has never signed in', async () => {
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toEqual({
			ok: true,
			message: m.household_member_joined_emailed({ email: EMAIL })
		});
		expect(inviteUserByEmail).toHaveBeenCalledWith(EMAIL, {
			redirectTo: `${ORIGIN}/auth/confirm`
		});
	});

	it('is content without an email when the account is already in use', async () => {
		inviteUserByEmail.mockResolvedValue({ error: { code: 'email_exists', message: 'exists' } });
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toEqual({
			ok: true,
			message: m.household_member_joined({ email: EMAIL })
		});
	});

	it('keeps them in the household and says so when the email fails', async () => {
		inviteUserByEmail.mockResolvedValue({
			error: { code: 'over_email_send_rate_limit', message: 'too many' }
		});
		const failed = {
			ok: true,
			emailFailed: true,
			message: m.household_member_joined_email_failed({ email: EMAIL })
		};
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toEqual(failed);
		env.SUPABASE_SECRET_KEY = undefined;
		expect(await inviteMember(locals('joined').locals, EMAIL, ORIGIN)).toEqual(failed);
	});
});

describe('inviteMember, for a new address', () => {
	it('sends the invitation', async () => {
		const { locals: l, cancel } = locals('invited');
		expect(await inviteMember(l, EMAIL, ORIGIN)).toEqual({
			ok: true,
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
