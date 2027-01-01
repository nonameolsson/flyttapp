import { error, fail, redirect } from '@sveltejs/kit';
import { parseAreaForm } from '#lib/area.ts';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { leftHouseholdNote, waitingInvite } from '#lib/household.ts';
import {
	canSkip,
	currentStep,
	extraHomeFields,
	hasFound,
	homeSearchForm,
	nextStep,
	parseNewHome,
	PLACE_COOKIE,
	RESTART_COOKIE,
	startPage,
	townAreaForm,
	wizardSteps,
	type Place,
	type WizardState,
	type WizardStep
} from '#lib/onboarding.ts';
import { m } from '#lib/paraglide/messages.js';
import { parseSearchForm, SETTINGS_LIMITS } from '#lib/preferences.ts';
import { deleteAccount } from '#lib/server/account.ts';
import { describeAction, describeAvailable } from '#lib/server/describe-wishes.ts';
import {
	acceptInvitation,
	declineInvitation,
	myInvitation,
	notifyHouseholdChange
} from '#lib/server/household.ts';
import {
	cancelInvitation,
	inviteMember,
	resendInvitation,
	withdrawInvitation
} from '#lib/server/invite.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import { saveStatus } from '#lib/server/listing-changes.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';
import { loadWizardState, startAddress } from '#lib/server/onboarding.ts';
import { tellOtherMember } from '#lib/server/status-notices.ts';
import { forgetVisitorWishes, visitorWishes } from '#lib/server/visitor-wishes.ts';
import { parseTownId, townFromRow } from '#lib/towns.ts';
import { isEven, weightFields } from '#lib/visitor.ts';
import { parseWeightOverrides } from '#lib/wishes/describe.ts';
import type { Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/**
 * The first-run setup wizard (spec 7.1). A new member answers a few short
 * steps, each saved when they go on; `?step=` names the step. Members who
 * finished it (profile.onboarded_at) are sent to the feed, unless they
 * opened it again from Settings > Account on this device (a replay).
 */

type WizardMember = {
	id: string;
	name: string;
	email: string;
	self: boolean;
	/** Set for someone who has not signed in yet; read only where the wizard speaks of the invitation. */
	waiting: ReturnType<typeof waitingInvite> | null;
};

type Profile = {
	household_id: string | null;
	display_name: string | null;
	onboarded_at: string | null;
	left_household_name: string | null;
	left_household_reason: 'removed' | 'left' | 'deleted' | null;
};

async function loadProfile(locals: App.Locals): Promise<Profile> {
	if (!locals.user) redirect(303, '/login');
	const { data: profile } = await locals.supabase
		.from('profile')
		.select('household_id, display_name, onboarded_at, left_household_name, left_household_reason')
		.eq('id', locals.user.id)
		.single();
	if (!profile) error(500, 'Profile missing');
	return profile;
}

/**
 * A replay: a member who finished the wizard opened it again on this device.
 * Their mark stays set, so the rest of the app keeps working everywhere.
 */
function isReplay(cookies: Cookies, profile: Profile): boolean {
	return (
		Boolean(profile.household_id && profile.onboarded_at) && cookies.get(RESTART_COOKIE) === '1'
	);
}

/** What the founder has answered about where they are in the move, on this device. */
function placeOf(cookies: Cookies): Place | null {
	const place = cookies.get(PLACE_COOKIE);
	return place === 'found' || place === 'looking' ? place : null;
}

/** What the wizard knows. A replay goes by what is saved, not by an old answer. */
function wizardState(
	{ locals, cookies }: Pick<RequestEvent, 'locals' | 'cookies'>,
	profile: Profile
): Promise<WizardState> {
	return loadWizardState(locals, profile, isReplay(cookies, profile) ? null : placeOf(cookies));
}

/**
 * Where to go after a step: the next one, or the finish. `saved` names the
 * step whose answer was just written, so the ring can mark it (and only it).
 */
function onward(state: WizardState, step: WizardStep, saved = true): never {
	const next = nextStep(wizardSteps(state), step) ?? step;
	redirect(303, `/onboarding?step=${next}${saved ? `&saved=${step}` : ''}`);
}

export const load: PageServerLoad = async ({ locals, url, cookies }) => {
	const profile = await loadProfile(locals);
	const replay = isReplay(cookies, profile);
	if (profile.household_id && profile.onboarded_at && !replay) redirect(303, '/');

	const state = await wizardState({ locals, cookies }, profile);
	const steps = wizardSteps(state);
	const step = currentStep(state, url.searchParams.get('step'));
	// What a new member filled in on the public page (spec 7.22), offered in the
	// steps they have not answered. The picked town is read again by its id.
	const wishes = replay ? null : visitorWishes(cookies);
	const { data: wishedTown } = wishes?.townId
		? await locals.supabase
				.from('town')
				.select('id, name, municipality, county, lat, lng')
				.eq('id', wishes.townId)
				.maybeSingle()
		: { data: null };
	const base = {
		wishes: wishes && {
			town: wishes.town,
			picked: wishedTown && wishedTown.name === wishes.town ? townFromRow(wishedTown) : null,
			roomsMin: wishes.roomsMin,
			rentMax: wishes.rentMax,
			// The page's sliders, only when somebody has moved one.
			weights: isEven(wishes.weights) ? [] : weightFields(wishes.weights)
		},
		steps,
		step,
		founder: state.founder,
		place: hasFound(state) ? ('found' as const) : ('looking' as const),
		askPlace: !replay,
		start: startPage(state),
		underWay: state.underWay,
		// Opened again from Settings > Account: offer a way back to the app.
		restarted: replay,
		skippable: canSkip(step, state),
		// The step whose answer was just written, for the ring's mark.
		saved: steps.find((s) => s === url.searchParams.get('saved')) ?? null,
		displayName: profile.display_name ?? '',
		leftNote: leftHouseholdNote(profile.left_household_reason, profile.left_household_name)
	};

	if (!profile.household_id) {
		return {
			...base,
			household: null,
			newHome: null,
			areas: [] as string[],
			rentMax: null,
			members: [] as WizardMember[],
			pendingInvite: null,
			invitation: await myInvitation(locals),
			listings: 0,
			preferences: null,
			catalog: [],
			currentSources: null,
			describe: false
		};
	}

	const [
		household,
		areas,
		preferences,
		members,
		invitations,
		listings,
		catalog,
		describe,
		waiting
	] = await Promise.all([
		locals.supabase
			.from('household')
			.select('name, areas_changed_at, areas_fetched_at')
			.eq('id', profile.household_id)
			.single(),
		locals.supabase.from('search_area').select('name, qasa_area, landlords').order('created_at'),
		locals.supabase
			.from('user_preferences')
			.select('rent_max, rooms_min, target_move_in, second_hand, second_hand_min_months')
			.eq('user_id', locals.user!.id)
			.single(),
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		locals.supabase
			.from('household_invitation')
			.select('id, email, created_at, accepted_at')
			.order('created_at', { ascending: false }),
		// Live listings, so the town's tag can say how many were found.
		locals.supabase
			.from('listing')
			.select('id', { count: 'exact', head: true })
			.is('removed_at', null),
		step === 'town' ? loadLandlords(locals.supabase) : Promise.resolve([]),
		step === 'home' ? describeAvailable(locals) : Promise.resolve(false),
		step === 'invite' || base.saved === 'invite'
			? locals.supabase.rpc('household_waiting_members').then(({ data }) => data ?? [])
			: Promise.resolve([])
	]);
	if (!household.data) error(500, 'Household missing');

	// What the first area fetches now, so the town step can say so before
	// anything new is picked.
	const first = areas.data?.[0];
	const currentSources =
		step === 'town' && first
			? {
					qasa: first.qasa_area !== null,
					landlords: first.landlords.flatMap((id) => catalog.find((l) => l.id === id)?.name ?? [])
				}
			: null;

	// Asked for already, so this is the same answer.
	const move = state.signed
		? (await loadCurrentMove(locals.supabase, locals.user!.id))?.move
		: null;

	return {
		...base,
		household: household.data,
		newHome: move
			? {
					address: move.address ?? move.title ?? '',
					move_in_on: move.plan?.move_in_on ?? move.available_from ?? ''
				}
			: null,
		areas: (areas.data ?? []).map((a) => a.name),
		rentMax: preferences.data?.rent_max ?? null,
		members: (members.data ?? []).map((p): WizardMember => {
			const sentAt = waiting.find((w) => w.user_id === p.id)?.sent_at;
			return {
				id: p.id,
				name: p.display_name?.trim() || p.email,
				email: p.email,
				self: p.id === locals.user!.id,
				waiting: sentAt ? waitingInvite(sentAt, p.email, invitations.data ?? []) : null
			};
		}),
		pendingInvite: invitations.data?.find((i) => i.accepted_at === null) ?? null,
		invitation: null,
		listings: listings.count ?? 0,
		preferences: preferences.data,
		catalog: catalog.map((l) => ({
			id: l.id,
			name: l.name,
			municipality: l.municipality,
			municipalities: l.municipalities,
			boio_slug: l.boio_slug ?? null,
			website: null
		})),
		currentSources,
		describe
	};
};

/** Saves the member's own name, when one was given. */
async function saveName(event: RequestEvent, name: string): Promise<boolean> {
	const { error: nameError } = await event.locals.supabase
		.from('profile')
		.update({ display_name: name === '' ? null : name })
		.eq('id', event.locals.user!.id);
	if (nameError) console.error('Saving the name failed', nameError.message);
	return !nameError;
}

/**
 * They are looking after all: the home this wizard saved goes. One with a plan, or
 * that a source has given, is not the wizard's and stays.
 */
async function dropNewHome({ locals }: RequestEvent): Promise<boolean> {
	const move = (await loadCurrentMove(locals.supabase, locals.user!.id))?.move;
	if (!move || move.plan) return true;
	const { error: removeError } = await locals.supabase
		.from('listing')
		.delete()
		.eq('id', move.id)
		.eq('created_by', locals.user!.id);
	if (removeError) console.error('Removing the new home failed', removeError.message);
	return !removeError;
}

export const actions: Actions = {
	/**
	 * Step 1 for the founder: their name and where they are in the move. It makes the
	 * household too, whose name can be changed under Vi > Hushåll.
	 */
	household: async (event) => {
		const form = await event.request.formData();
		const displayName = formText(form, 'display_name');
		const place: Place = form.get('place') === 'found' ? 'found' : 'looking';
		const values = { display_name: displayName, place };
		const profile = await loadProfile(event.locals);
		// The name signs messages to landlords, so one is needed.
		if (
			(displayName === '' && !profile.display_name) ||
			displayName.length > SETTINGS_LIMITS.display_name.max
		) {
			return fail(400, { values, nameError: m.onboarding_error_name() });
		}
		if (!profile.household_id) {
			const { error: rpcError } = await event.locals.supabase.rpc('create_household', {
				p_name: m.onboarding_name_placeholder()
			});
			if (rpcError) return fail(400, { values, error: databaseErrorMessage(rpcError.message) });
		}
		// Not asked in a replay, nor once there is a home.
		if (form.has('place')) {
			event.cookies.set(PLACE_COOKIE, place, { path: '/', sameSite: 'lax', httpOnly: true });
		}
		if (place === 'looking' && form.has('place') && !(await dropNewHome(event)))
			return fail(500, { values, error: m.error_generic() });
		// An emptied field keeps the name already saved.
		if (displayName !== '' && !(await saveName(event, displayName)))
			return fail(500, { values, error: m.error_generic() });

		onward(await wizardState(event, await loadProfile(event.locals)), 'household');
	},

	/** Step 1 for an invited member: their name. */
	name: async (event) => {
		const displayName = formText(await event.request.formData(), 'display_name');
		const values = { display_name: displayName };
		if (displayName === '' || displayName.length > SETTINGS_LIMITS.display_name.max) {
			return fail(400, { values, nameError: m.onboarding_error_name() });
		}
		if (!(await saveName(event, displayName)))
			return fail(500, { values, error: m.error_generic() });
		const profile = await loadProfile(event.locals);
		onward(await wizardState(event, profile), 'name');
	},

	/**
	 * The town: the household's first search area, from a picked town or a
	 * typed place with coordinates. Saving it starts the fetch for it.
	 */
	town: async (event) => {
		const form = await event.request.formData();
		const name = formText(form, 'name');
		const typedCenter = formText(form, 'center');
		const townId = parseTownId(form.get('town_id'));
		const values = { name, center: typedCenter, town_id: townId === null ? '' : String(townId) };

		// Going back to this step changes the first area instead of adding one.
		const { data: first } = await event.locals.supabase
			.from('search_area')
			.select('id, name, town_id')
			.order('created_at')
			.limit(1)
			.maybeSingle();
		const profile = await loadProfile(event.locals);
		// An unchanged town keeps the area as it is: nothing to save. The same
		// name with another picked town (Sweden has many) is a change.
		if (first && name === first.name && (townId === null || townId === first.town_id)) {
			onward(await wizardState(event, profile), 'town', false);
		}

		const [catalog, town] = await Promise.all([
			loadLandlords(event.locals.supabase),
			townId === null
				? Promise.resolve(null)
				: event.locals.supabase
						.from('town')
						.select('id, name, municipality, county, lat, lng')
						.eq('id', townId)
						.maybeSingle()
						.then(({ data }) => (data ? townFromRow(data) : null))
		]);
		const picked = town && town.name === name ? town : null;
		const parsed = parseAreaForm(
			townAreaForm(
				{
					name,
					center: picked ? picked.center : typedCenter,
					townId: picked ? picked.id : null,
					municipality: picked ? picked.municipality : name
				},
				catalog
			),
			catalog.map((l) => l.id)
		);
		if (!parsed.ok) return fail(400, { values, townErrors: parsed.errors });

		// A new town brings its own sources: Qasa for its name and the landlords
		// in its municipality, as the step's hint lists them.
		const { error: saveError } = first
			? await event.locals.supabase.from('search_area').update(parsed.value).eq('id', first.id)
			: await event.locals.supabase.from('search_area').insert(parsed.value);
		if (saveError) {
			return fail(400, { values, error: databaseErrorMessage(saveError.message) });
		}
		// A replay moving the household's search tells the other member.
		if (first && isReplay(event.cookies, profile)) {
			await notifyHouseholdChange(event.locals, 'town', parsed.value.name);
		}

		onward(await wizardState(event, profile), 'town');
	},

	/**
	 * The home they have found: saved as a signed home, which is what Flytten makes
	 * a plan for. Coming back to the step corrects it.
	 */
	new_home: async (event) => {
		const form = await event.request.formData();
		const parsed = parseNewHome(form);
		const values = {
			address: formText(form, 'address'),
			move_in_on: formText(form, 'move_in_on')
		};
		if (!parsed.ok) return fail(400, { values, newHomeErrors: parsed.errors });

		const { supabase } = event.locals;
		const profile = await loadProfile(event.locals);
		if (!profile.household_id) redirect(303, '/onboarding');
		const loaded = await loadCurrentMove(supabase, event.locals.user!.id);
		if (!loaded) return fail(500, { values, error: m.error_generic() });
		if (loaded.move) {
			// A home a source has given is not theirs to correct: then nothing changes.
			const { error: saveError } = await supabase
				.from('listing')
				.update(parsed.value)
				.eq('id', loaded.move.id)
				.not('created_by', 'is', null);
			if (saveError) {
				console.error('Correcting the new home failed', saveError.message);
				return fail(500, { values, error: m.error_generic() });
			}
		} else {
			const { data: created, error: insertError } = await supabase
				.from('listing')
				.insert({ ...parsed.value, created_by: event.locals.user!.id })
				.select('id')
				.single();
			if (insertError) {
				console.error('Adding the new home failed', insertError.message);
				return fail(500, { values, error: m.error_generic() });
			}
			const { error: sourceError } = await supabase
				.from('listing_source')
				.insert({ listing_id: created.id, source: 'manual' });
			if (sourceError) console.error('Adding its source failed', sourceError.message);
			const signed =
				!sourceError &&
				(await saveStatus(supabase, created.id, {
					status: 'signed',
					viewing_at: null,
					answer_by: null
				}));
			if (!signed) {
				// Half a home would stand in the list without being the new one.
				await supabase.from('listing').delete().eq('id', created.id);
				return fail(500, { values, error: m.error_generic() });
			}
			tellOtherMember(event.url.origin, created.id);
		}
		const state = await wizardState(event, profile);
		onward({ ...state, signed: true }, 'new_home');
	},

	/** The member's own wishes: highest rent, fewest rooms, move-in date. */
	home: async (event) => {
		const form = await event.request.formData();
		const wishes = {
			rent_max: formText(form, 'rent_max'),
			rooms_min: formText(form, 'rooms_min'),
			target_move_in: formText(form, 'target_move_in')
		};
		const secondHand = {
			second_hand: formText(form, 'second_hand'),
			second_hand_min_months: formText(form, 'second_hand_min_months')
		};
		const values = { ...wishes, ...secondHand };
		const { data: saved } = await event.locals.supabase
			.from('user_preferences')
			.select(
				'rent_min, rent_max, over_budget_pct, include_utilities, radius_km, rooms_min, rooms_max, target_move_in'
			)
			.eq('user_id', event.locals.user!.id)
			.single();
		if (!saved) error(500, 'Preferences missing');

		// A used description can set fields the step does not show, and weights (issue #158).
		const parsed = parseSearchForm(
			homeSearchForm(
				saved,
				wishes,
				extraHomeFields(form),
				form.has('second_hand') ? secondHand : null
			)
		);
		const weights = parseWeightOverrides(form);
		if (!parsed.ok) return fail(400, { values, homeErrors: parsed.errors });
		if (!weights) return fail(400, { values, error: m.error_generic() });

		const { error: saveError } = await event.locals.supabase
			.from('user_preferences')
			.update({ ...parsed.value, ...weights })
			.eq('user_id', event.locals.user!.id);
		if (saveError) {
			console.error('Saving search wishes failed', saveError.message);
			return fail(500, { values, error: m.error_generic() });
		}

		// Saved now: a second visit to the step shows what was saved.
		forgetVisitorWishes(event.cookies);
		const profile = await loadProfile(event.locals);
		onward(await wizardState(event, profile), 'home');
	},

	/** Reads a description into a proposal for the wishes step; saves nothing (issue #158). */
	describe: async ({ request, locals }) => describeAction(locals, await request.formData()),

	/** Invites the other person; on success the wizard moves on. */
	invite: async (event) => {
		const email = formText(await event.request.formData(), 'email').toLowerCase();
		const result = await inviteMember(event.locals, email, event.url.origin);
		if (!result.ok) return fail(result.status, { values: { email }, error: result.message });
		// They are in, but do not know it: stay on the step, which says so (the form's
		// address names the step, or the wizard would open its first unanswered one).
		if (result.emailFailed) return { emailWarning: result.message };
		const profile = await loadProfile(event.locals);
		onward(await wizardState(event, profile), 'invite');
	},

	// What can be done about the invitation while it waits, as under Settings >
	// Household. Withdrawing one gives its address back, to be corrected.
	resend: async ({ request, locals, url }) => {
		const result = await resendInvitation(
			locals,
			formText(await request.formData(), 'id'),
			url.origin
		);
		if (!result.ok) return fail(result.status, { emailWarning: result.message });
		return { inviteSent: result.message };
	},

	withdraw: async ({ request, locals }) => {
		const result = await withdrawInvitation(locals, formText(await request.formData(), 'id'));
		if (!result.ok) return fail(result.status, { error: result.message });
		return { values: { email: result.email }, withdrawn: result.message };
	},

	cancel: async ({ request, locals }) => {
		const result = await cancelInvitation(locals, formText(await request.formData(), 'id'));
		if (!result.ok) return fail(result.status, { error: result.message });
		return { values: { email: result.email }, withdrawn: result.message };
	},

	/** Joins the household that invited someone who has none (spec 7.1). */
	acceptInvitation: async ({ request, locals }) => {
		const result = await acceptInvitation(locals, await request.formData());
		if (!result.ok) return fail(400, { invitationError: result.message });
		redirect(303, '/onboarding');
	},

	declineInvitation: async ({ request, locals }) => {
		const result = await declineInvitation(locals, await request.formData());
		if (!result.ok) return fail(400, { invitationError: result.message });
		redirect(303, '/onboarding');
	},

	/**
	 * Marks the wizard as done and opens the app where the household is: Flytten,
	 * På gång or the feed. With a home found and no town to search in, the search
	 * is over for the member, until they say otherwise under Vi. A replay is already marked
	 * done: leaving it only forgets the replay and returns to Settings > Account,
	 * where it started.
	 */
	finish: async ({ locals, cookies }) => {
		const profile = await loadProfile(locals);
		if (!profile.household_id) redirect(303, '/onboarding');
		if (isReplay(cookies, profile)) {
			cookies.delete(RESTART_COOKIE, { path: '/' });
			redirect(303, '/settings/account?replay_done');
		}
		const state = await wizardState({ locals, cookies }, profile);
		// Already done without a replay (it ended in another tab): keep the
		// mark as it was.
		if (profile.onboarded_at) redirect(303, '/settings/account?replay_done');
		const start = await startAddress(locals, state);
		if (state.signed && hasFound(state)) {
			const home = (await loadCurrentMove(locals.supabase, locals.user!.id))?.move;
			const { error: overError } = await locals.supabase
				.from('user_preferences')
				.update({ alerts_paused: true, search_asked_listing_id: home?.id ?? null })
				.eq('user_id', locals.user!.id);
			// Flytten asks instead.
			if (overError) console.error('Ending the search failed', overError.message);
		}
		const { error: saveError } = await locals.supabase
			.from('profile')
			.update({ onboarded_at: new Date().toISOString() })
			.eq('id', locals.user!.id);
		if (saveError) {
			console.error('Finishing the wizard failed', saveError.message);
			return fail(500, { error: m.error_generic() });
		}
		forgetVisitorWishes(cookies);
		cookies.delete(PLACE_COOKIE, { path: '/' });
		redirect(303, start);
	},

	/** Deletes the account of someone without a household (spec 7.1, 10). */
	deleteAccount: async ({ request, locals }) => {
		if ((await request.formData()).get('confirm') !== 'on') {
			return fail(400, { deleteError: m.account_delete_unconfirmed() });
		}
		const result = await deleteAccount(locals, false);
		if (!result.ok) return fail(400, { deleteError: result.message });
		redirect(303, '/login?account_deleted');
	}
};
