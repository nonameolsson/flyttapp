import type { SupabaseClient } from '@supabase/supabase-js';
import { HOME_LINK_DAYS, homeLinkName } from '#lib/shortlist.ts';
import type { Database, Language } from '#lib/supabase/database.types.ts';

/**
 * The token of the link to one home's page (spec 7.3), as the member: the one
 * that works, for longer, or a new one.
 */
export async function shareHome(
	supabase: SupabaseClient<Database>,
	listingId: string,
	language: Language
): Promise<{ ok: true; token: string } | { ok: false; status: 404 | 500 }> {
	const { data: listing, error: loadError } = await supabase
		.from('listing')
		.select('address, type')
		.eq('id', listingId)
		.maybeSingle();
	// An invalid id is not a server error.
	if (loadError && loadError.code !== '22P02') {
		console.error('Loading the home to share failed', loadError.code);
		return { ok: false, status: 500 };
	}
	if (!listing) return { ok: false, status: 404 };

	const { data: token, error } = await supabase.rpc('share_home', {
		p_listing_id: listingId,
		p_name: homeLinkName(listing, language),
		p_language: language,
		p_days: HOME_LINK_DAYS
	});
	if (error) {
		console.error('Sharing a home failed', error.code, error.message);
		return { ok: false, status: 500 };
	}
	return { ok: true, token };
}
