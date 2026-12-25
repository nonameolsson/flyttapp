import { fail } from '@sveltejs/kit';
import { shortcutFor } from '#lib/autofill/form.ts';
import { FORM_FIELDS } from '#lib/finance/finance.ts';
import type { Actions, PageServerLoad } from './$types';

/** What nearly every form asks for, in the order of Om er. Contact persons are asked for less often. */
const WANTED = [
	'first_name',
	'last_name',
	'home_address',
	'home_postal_code',
	'home_city'
] as const;

export const load: PageServerLoad = async ({ locals, url }) => {
	const userId = locals.user!.id;
	const [key, finances, profile] = await Promise.all([
		locals.supabase
			.from('autofill_key')
			.select('created_at, last_used_at')
			.eq('user_id', userId)
			.maybeSingle(),
		locals.supabase
			.from('finance_profile')
			.select([...FORM_FIELDS, 'employer', 'monthly_income'].join(', ') as '*')
			.eq('user_id', userId)
			.maybeSingle(),
		locals.supabase.from('profile').select('phone').eq('id', userId).single()
	]);
	if (key.error) console.error('Loading the autofill key failed', key.error.message);
	// Only says what is missing: without them the page still works.
	if (finances.error) console.error('Loading the form details failed', finances.error.message);

	return {
		key: key.data,
		/** There may be a key all the same: making one replaces it. */
		keyUnread: key.error !== null,
		shortcut: shortcutFor(url.origin),
		missing: finances.error
			? []
			: [...WANTED, 'employer' as const, 'monthly_income' as const].filter(
					(name) => (finances.data?.[name] ?? null) === null
				),
		phoneMissing: !profile.error && profile.data.phone === null
	};
};

export const actions: Actions = {
	/** A new key; an earlier one stops working. It is in the answer once and never stored readable. */
	key: async ({ locals }) => {
		const { data, error } = await locals.supabase.rpc('create_autofill_key');
		if (error || !data) {
			console.error('Making an autofill key failed', error?.code, error?.message);
			return fail(500, { keyFailed: true });
		}
		return { newKey: data };
	},

	off: async ({ locals }) => {
		const { error } = await locals.supabase
			.from('autofill_key')
			.delete()
			.eq('user_id', locals.user!.id);
		if (error) {
			console.error('Removing an autofill key failed', error.code, error.message);
			return fail(500, { keyFailed: true });
		}
		return { keyOff: true };
	}
};
