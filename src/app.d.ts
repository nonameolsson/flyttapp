import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';

// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		interface Locals {
			supabase: SupabaseClient<Database>;
			/** The signed-in user's id and email, or null. Verified on every request. */
			user: { id: string; email: string } | null;
		}
		// interface Error {}
		// interface PageData {}
		interface PageState {
			/** A listing's photo viewer is open (shallow routing, so "back" closes it). */
			photoViewer?: boolean;
			/** Homes are being picked on På gång, closed by "back" in the same way. */
			picking?: boolean;
			/** The picking began with the homes seen, which then stand first. */
			seenFirst?: boolean;
			/** The map's camera view is open, closed by "back" in the same way. */
			cameraView?: boolean;
		}
		// interface Platform {}
	}
}

export {};
