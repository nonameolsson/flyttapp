import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/**
 * A followed landlord's vacancy page changed without a new listing (issue
 * #51). A notification can only open an address inside the app, so its
 * notice points here: what changed, in the AI's sentence when there is one
 * (issue #160), and a link on to the landlord's own page. Only pages an
 * admin stored in the catalog are linked; only changes the member was told
 * about are shown.
 */
export const load: PageServerLoad = async ({ params, locals }) => {
	const [landlordResult, changesResult, preferencesResult] = await Promise.all([
		locals.supabase.from('landlord').select('name, vacancy_url').eq('id', params.id).maybeSingle(),
		locals.supabase.rpc('vacancy_page_changes', { p_landlord: params.id }),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.maybeSingle()
	]);
	if (landlordResult.error) {
		console.error('Loading the vacancy page failed', landlordResult.error.message);
		error(500, 'Could not load the vacancy page');
	}
	const landlord = landlordResult.data;
	const url = landlord?.vacancy_url;
	if (!landlord || !url || !/^https?:\/\//.test(url)) error(404, 'Not found');
	// Before its migration is applied the function is missing: the link alone is shown.
	if (changesResult.error) {
		console.error('Loading vacancy page changes failed', changesResult.error.message);
	}

	return {
		landlord: { name: landlord.name, url },
		changes: changesResult.data ?? [],
		timeZone: preferencesResult.data?.time_zone ?? 'Europe/Stockholm'
	};
};
