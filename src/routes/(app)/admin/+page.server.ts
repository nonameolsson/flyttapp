import { fail } from '@sveltejs/kit';
import {
	PUBLIC_SUPABASE_PUBLISHABLE_KEY,
	PUBLIC_SUPABASE_URL,
	PUBLIC_VAPID_PUBLIC_KEY
} from '$app/env/public';
import {
	FETCH_SECRET,
	SUPABASE_SECRET_KEY,
	VAPID_PRIVATE_KEY,
	VAPID_SUBJECT
} from '$app/env/private';
import { checkEnv, checkMigrations } from '#lib/admin.ts';
import { parseAreaForm } from '#lib/area.ts';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import { sendTestNotification } from '#lib/server/alerts.ts';
import { fetchListings, runAlerts } from '#lib/server/operations.ts';
import { vapidDetails, webPushSender } from '#lib/server/push.ts';
import { ADAPTERS } from '#lib/server/sources/index.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The admin page: run a fetch, read fetch and alert history, see every
 * household and its search areas, start a household, and check the setup.
 * Every load and action checks the admin role first (requireAdmin); the
 * database functions check it again.
 */

// The migration files in the repository; only their names are used.
const MIGRATION_FILES = Object.keys(
	import.meta.glob('/supabase/migrations/*.sql', { query: '?raw', import: 'default' })
);

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);

	const [overview, health, scrapeRuns, alertRuns, landlords, suggestions] = await Promise.all([
		locals.supabase.rpc('admin_overview'),
		locals.supabase.rpc('admin_health'),
		locals.supabase
			.from('scrape_run')
			.select('*')
			.order('started_at', { ascending: false })
			.limit(40),
		locals.supabase
			.from('alert_run')
			.select('*')
			.order('started_at', { ascending: false })
			.limit(15),
		loadLandlords(locals.supabase),
		locals.supabase.rpc('admin_landlord_suggestions')
	]);
	for (const [name, result] of Object.entries({
		overview,
		health,
		scrapeRuns,
		alertRuns,
		suggestions
	})) {
		if (result.error) console.error(`Admin page: loading ${name} failed`, result.error.message);
	}

	return {
		sources: ADAPTERS.map((adapter) => adapter.name),
		households: overview.data ?? [],
		landlords,
		pendingSuggestions: suggestions.data?.length ?? 0,
		scrapeRuns: scrapeRuns.data ?? [],
		alertRuns: alertRuns.data ?? [],
		database: health.data ?? null,
		migrations: checkMigrations(MIGRATION_FILES, health.data?.migrations ?? null),
		env: checkEnv({
			PUBLIC_SUPABASE_URL,
			PUBLIC_SUPABASE_PUBLISHABLE_KEY,
			SUPABASE_SECRET_KEY,
			FETCH_SECRET,
			PUBLIC_VAPID_PUBLIC_KEY,
			VAPID_PRIVATE_KEY,
			VAPID_SUBJECT
		})
	};
};

export const actions: Actions = {
	/** Fetches every source, or one, now. Alerts wait for the next run. */
	fetch: async ({ request, locals }) => {
		await requireAdmin(locals);
		const source = formText(await request.formData(), 'source');
		if (source !== '' && !ADAPTERS.some((adapter) => adapter.name === source)) {
			return fail(400, { fetchError: m.error_generic() });
		}
		const startedAt = Date.now();
		try {
			const results = await fetchListings(createAdminClient(), source || undefined);
			return { fetched: { results, seconds: Math.round((Date.now() - startedAt) / 100) / 10 } };
		} catch (err) {
			console.error('Admin fetch failed', err);
			return fail(500, { fetchError: err instanceof Error ? err.message : String(err) });
		}
	},

	/** Sends pending alerts now, exactly like the hourly run. */
	alerts: async ({ locals, url }) => {
		await requireAdmin(locals);
		const outcome = await runAlerts(createAdminClient(), url.origin);
		if (!outcome) return fail(503, { alertsError: m.admin_push_off() });
		if ('error' in outcome) return fail(500, { alertsError: outcome.error });
		return { alertsRun: outcome };
	},

	/** Sends the test notification to the admin's own devices. */
	testPush: async ({ locals, url }) => {
		await requireAdmin(locals);
		const vapid = vapidDetails(url.origin);
		if (!vapid) return fail(503, { testResult: 'off' as const });
		const { data: profile } = await locals.supabase
			.from('profile')
			.select('language')
			.eq('id', locals.user!.id)
			.single();
		try {
			const sent = await sendTestNotification(
				createAdminClient(),
				locals.user!.id,
				profile?.language ?? 'sv',
				webPushSender(vapid)
			);
			return { testResult: 'sent' as const, testDevices: sent };
		} catch (err) {
			console.error('Admin test notification failed', err);
			return fail(500, { testResult: 'failed' as const });
		}
	},

	/** Starts a household for someone new and invites them (or adds them, if they have an account). */
	createHousehold: async ({ request, locals, url }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const name = formText(form, 'name');
		const email = formText(form, 'email').toLowerCase();
		const values = { name, email };

		const { data, error } = await locals.supabase.rpc('admin_create_household', {
			p_name: name,
			p_email: email
		});
		if (error || !data) {
			return fail(400, { values, createError: databaseErrorMessage(error?.message) });
		}
		if (data.result === 'joined') {
			return { created: m.household_member_joined({ email }) };
		}

		// A new person: Supabase sends the invitation email, and creating their
		// account adds them to the new household (see handle_new_user()).
		const undo = () =>
			locals.supabase.rpc('admin_remove_household', { p_household: data.household_id });
		if (!SUPABASE_SECRET_KEY) {
			await undo();
			return fail(500, { values, createError: m.error_invites_not_configured() });
		}
		const { error: sendError } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
			redirectTo: `${url.origin}/auth/confirm`
		});
		if (sendError) {
			console.error('Sending invitation failed', sendError.message);
			await undo();
			return fail(502, { values, createError: m.error_invite_email_failed() });
		}
		return { created: m.household_invite_sent({ email }) };
	},

	removeHousehold: async ({ request, locals }) => {
		await requireAdmin(locals);
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.rpc('admin_remove_household', { p_household: id });
		if (error)
			return fail(400, { household: id, householdError: databaseErrorMessage(error.message) });
		return { householdRemoved: true };
	},

	addArea: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const household = formText(form, 'household');
		const parsed = parseAreaForm(
			form,
			(await loadLandlords(locals.supabase)).map((landlord) => landlord.id)
		);
		if (!parsed.ok) {
			return fail(400, { household, areaError: m.admin_area_invalid() });
		}
		const area = parsed.value;
		const { error } = await locals.supabase.rpc('admin_add_search_area', {
			p_household: household,
			p_name: area.name,
			p_center_lat: area.center_lat,
			p_center_lng: area.center_lng,
			p_qasa_area: area.qasa_area,
			p_landlords: area.landlords
		});
		if (error) return fail(400, { household, areaError: databaseErrorMessage(error.message) });
		return { household, areaSaved: true };
	},

	removeArea: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const household = formText(form, 'household');
		const { error } = await locals.supabase.rpc('admin_remove_search_area', {
			p_area: formText(form, 'id')
		});
		if (error) return fail(400, { household, areaError: m.error_generic() });
		return { household, areaRemoved: true };
	}
};
