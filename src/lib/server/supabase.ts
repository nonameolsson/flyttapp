import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { Cookies } from '@sveltejs/kit';
import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';
import { SUPABASE_SECRET_KEY } from '$app/env/private';
import type { Database } from '#lib/supabase/database.types.ts';

function required(name: string, value: string | undefined): string {
	if (!value) {
		throw new Error(`${name} is not set. Copy .env.example to .env, or set it in Vercel.`);
	}
	return value;
}

/** A Supabase client acting as the signed-in user, so row-level security applies. */
export function createUserClient(cookies: Cookies) {
	return createServerClient<Database>(
		required('PUBLIC_SUPABASE_URL', PUBLIC_SUPABASE_URL),
		required('PUBLIC_SUPABASE_PUBLISHABLE_KEY', PUBLIC_SUPABASE_PUBLISHABLE_KEY),
		{
			cookies: {
				getAll: () => cookies.getAll(),
				setAll: (cookiesToSet) => {
					for (const { name, value, options } of cookiesToSet) {
						cookies.set(name, value, { ...options, path: '/' });
					}
				}
			}
		}
	);
}

/**
 * A Supabase client with the secret key. It bypasses row-level security, so
 * use it only for the few server tasks that need it (sending invitations).
 */
export function createAdminClient() {
	return createClient<Database>(
		required('PUBLIC_SUPABASE_URL', PUBLIC_SUPABASE_URL),
		required('SUPABASE_SECRET_KEY', SUPABASE_SECRET_KEY),
		{ auth: { persistSession: false, autoRefreshToken: false } }
	);
}
