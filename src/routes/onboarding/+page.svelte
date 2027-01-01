<script lang="ts">
	import { flushSync, onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { INVITE_OUTCOME } from '#lib/household.ts';
	import InvitationCard from '#lib/household/InvitationCard.svelte';
	import WaitingInvite from '#lib/household/WaitingInvite.svelte';
	import FailureSlip from '#lib/optimistic/FailureSlip.svelte';
	import { kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import DeleteAccount from '#lib/account/DeleteAccount.svelte';
	import { areasNeedFetch } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { formatAmount, formatDate } from '#lib/listings/labels.ts';
	import { todayIn } from '#lib/queues.ts';
	import {
		EXTRA_HOME_FIELDS,
		localLandlords,
		MAX_ADDRESS_CHARS,
		nextStep,
		previousStep,
		type NewHomeErrors,
		type WizardStep
	} from '#lib/onboarding.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import type { Town } from '#lib/towns.ts';
	import DescribeWishes from '#lib/wishes/DescribeWishes.svelte';
	import { formValue, type DescribedWishes } from '#lib/wishes/describe.ts';
	import TownPicker from '../(app)/search/TownPicker.svelte';
	import DeviceStep from './DeviceStep.svelte';
	import KeyRing, { type RingTag } from './KeyRing.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Saving the town starts the fetch for it at once, so listings arrive
	// while the member answers the remaining steps.
	$effect(() => {
		const household = data.household;
		if (household?.areas_changed_at && areasNeedFetch(household)) {
			const changedAt = household.areas_changed_at;
			untrack(() => void areaRefresh.start(changedAt));
		}
	});

	const index = $derived(data.steps.indexOf(data.step));
	const back = $derived(previousStep(data.steps, data.step));
	const skip = $derived(data.skippable ? nextStep(data.steps, data.step) : null);

	// Leaving a step with changes on it (Back, Skip, a ring tag or leaving a
	// replay) drops them, so the wizard asks first, in its own slip. The
	// step's own submit is not leaving.
	let dirty = $state(false);
	let stepping = false;
	/** What to do if the member goes on without saving; null while not asking. */
	let pendingLeave = $state<(() => void) | null>(null);
	let unsavedSlip: HTMLElement | undefined = $state();
	let heading: HTMLElement | undefined = $state();
	afterNavigate(({ from, to }) => {
		dirty = false;
		pendingLeave = null;
		// Where one unlisted town is says nothing about the next.
		notListed = false;
		typedCenter = '';
		// The button that led here went with its step: the new question is where to go on.
		if (from?.url.pathname === to?.url.pathname) heading?.focus({ preventScroll: true });
	});
	async function ask(leave: () => void) {
		pendingLeave = leave;
		await tick();
		unsavedSlip?.querySelector('button')?.focus();
	}
	beforeNavigate((navigation) => {
		if (!dirty || stepping || navigation.willUnload || !navigation.to) return;
		const to = navigation.to.url;
		navigation.cancel();
		void ask(() => {
			dirty = false;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- a URL the wizard itself linked to
			void goto(to);
		});
	});
	function stay() {
		pendingLeave = null;
		heading?.focus({ preventScroll: true });
	}
	/** The replay's exits post a form; with changes on the step, ask first. */
	function guardExit(event: MouseEvent) {
		if (!dirty) return;
		event.preventDefault();
		const exit = (event.currentTarget as HTMLButtonElement).form;
		void ask(() => {
			dirty = false;
			exit?.requestSubmit();
		});
	}

	// The device tag shows this device's own state: notifications allowed here.
	let deviceOn = $state(false);
	onMount(() => {
		deviceOn = 'Notification' in window && Notification.permission === 'granted';
	});

	/** "Qasa, Boio och Ortens Bostäder" in the member's language. */
	function listSources(names: string[]): string {
		return new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(names);
	}

	const other = $derived(data.members.find((member) => !member.self) ?? null);

	/** What came of the invitation, said on the step after it. */
	const invited = $derived.by(() => {
		if (data.saved !== 'invite') return null;
		if (other) {
			return other.waiting
				? m.household_invite_sent({ email: other.email })
				: m.household_member_joined({ email: other.email });
		}
		return data.pendingInvite
			? m.household_invite_asked({ email: data.pendingInvite.email })
			: null;
	});

	const townNote = $derived.by(() => {
		if (data.areas.length === 0) return null;
		// The hourly run fetches them instead.
		if (areaRefresh.failed) return m.onboarding_tag_soon();
		if (areaRefresh.running || (data.household && areasNeedFetch(data.household))) {
			return m.onboarding_tag_fetching();
		}
		return m.onboarding_tag_found({ count: String(data.listings) });
	});

	/** A step the member has been through, or that a replay shows the saved answer of. */
	const reached = (step: WizardStep) => data.restarted || data.steps.indexOf(step) < index;

	const tags = $derived<RingTag[]>(
		data.steps.map((step) => {
			switch (step) {
				case 'household':
					return { step, value: data.displayName || null };
				case 'name':
					return { step, value: data.displayName || null };
				case 'town':
					return {
						step,
						value:
							data.areas.length > 1
								? `${data.areas[0]} +${data.areas.length - 1}`
								: (data.areas[0] ?? null),
						note: townNote
					};
				case 'home':
					// The rent there is from the start is no answer yet.
					return {
						step,
						value: data.rentMax === null || !reached(step) ? null : formatAmount(data.rentMax)
					};
				case 'new_home':
					return {
						step,
						value: data.newHome?.address || null,
						note: data.newHome?.move_in_on ? formatDate(data.newHome.move_in_on) : null
					};
				case 'invite':
					// An address is too long for the tag; what stands before the @ says who.
					return {
						step,
						value: (other?.name ?? data.pendingInvite?.email)?.split('@')[0] ?? null
					};
				case 'device':
					return { step, value: deviceOn && reached(step) ? m.onboarding_tag_device_on() : null };
			}
		})
	);

	/** What was sent when a step came back with an error. */
	const values = $derived<Record<string, string>>(
		form && 'values' in form && form.values ? (form.values as Record<string, string>) : {}
	);
	const formError = $derived(form && 'error' in form && form.error ? String(form.error) : null);
	const nameError = $derived(
		form && 'nameError' in form && form.nameError ? String(form.nameError) : null
	);
	const townErrors = $derived(
		form && 'townErrors' in form && form.townErrors ? form.townErrors : {}
	);
	const homeErrors = $derived<Record<string, string>>(
		form && 'homeErrors' in form && form.homeErrors
			? (form.homeErrors as Record<string, string>)
			: {}
	);
	const newHomeErrors = $derived<NewHomeErrors>(
		form && 'newHomeErrors' in form && form.newHomeErrors ? form.newHomeErrors : {}
	);

	const secondHand = $derived(values.second_hand ?? data.preferences?.second_hand ?? 'yes');
	const minMonths = $derived(data.preferences?.second_hand_min_months ?? 12);
	const secondHandLabel = {
		yes: () => m.settings_second_hand_yes(),
		min_months: () => m.onboarding_second_hand_months({ months: minMonths }),
		no: () => m.settings_second_hand_no()
	};

	/** What the last step says and its button opens, by where the household is. */
	const finish = $derived(
		{
			move: {
				why: m.onboarding_device_why_move({ address: data.newHome?.address ?? '' }),
				push: m.onboarding_push_move(),
				button: m.onboarding_finish_move()
			},
			ongoing: {
				why:
					data.underWay === 1
						? m.onboarding_device_why_ongoing_one()
						: m.onboarding_device_why_ongoing({ count: data.underWay }),
				push: m.onboarding_push_ongoing(),
				button: m.onboarding_finish_ongoing()
			},
			feed: {
				why: m.onboarding_device_why(),
				push: m.nudge_push_body(),
				button: m.onboarding_finish()
			}
		}[data.start]
	);

	// The town step: what was picked, and the landlords that come with it.
	// A town filled in on the public page (spec 7.22) stands there already.
	let townName = $state(untrack(() => values.name ?? data.areas[0] ?? data.wishes?.town ?? ''));
	let picked = $state<Town | null>(
		untrack(() => (values.name || data.areas.length > 0 ? null : (data.wishes?.picked ?? null)))
	);
	let typedCenter = $state(untrack(() => values.center ?? ''));
	let notListed = $state(false);
	/** Where an unlisted town is has to be typed: asked for, or refused without it. */
	const askCenter = $derived(!picked && (notListed || Boolean(townErrors.center)));
	async function showCenter() {
		notListed = true;
		await tick();
		document.getElementById('town-center')?.focus();
	}

	const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
	let typedMoveIn = $state<string>();
	const moveInPast = $derived.by(() => {
		const day = typedMoveIn ?? values.move_in_on ?? data.newHome?.move_in_on ?? '';
		return day !== '' && day < today;
	});
	const pickedLandlords = $derived(
		picked ? localLandlords(data.catalog, picked.municipality).map((l) => l.name) : []
	);

	// The wishes step: a used description fills the three fields in place, and
	// sends the fields the step does not show, and weights, as hidden inputs.
	let homeForm: HTMLFormElement | undefined = $state();
	let describedHidden = $state<[string, string][]>([]);
	/** The public page's sliders go along too, except those the description has set. */
	const visitorWeights = $derived(
		(data.wishes?.weights ?? []).filter(
			([name]) => !describedHidden.some(([described]) => described === name)
		)
	);
	const homeErrorElsewhere = $derived(
		Object.keys(homeErrors).some(
			(field) => !['rent_max', 'rooms_min', 'target_move_in'].includes(field)
		)
	);

	function applyDescribed(described: DescribedWishes) {
		const hidden: [string, string][] = [];
		for (const [name, value] of Object.entries(described.search)) {
			const text = formValue(name as keyof typeof described.search, value);
			const element = homeForm?.elements.namedItem(name);
			if (element instanceof HTMLInputElement) element.value = text;
			else if ((EXTRA_HOME_FIELDS as readonly string[]).includes(name)) hidden.push([name, text]);
		}
		for (const [name, weight] of Object.entries(described.weights)) {
			hidden.push([name, String(weight)]);
		}
		describedHidden = hidden;
	}

	/**
	 * Leaving the town's field picks the town, and what stands above the button
	 * changes height. Were the field left as the button is pressed, the button
	 * would move from under the finger and the press would be lost: it is left
	 * once the press is over, just before the form is sent.
	 */
	const keepStill = (event: MouseEvent) => event.preventDefault();
	function leaveField() {
		if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
		flushSync();
	}

	let busy = $state(false);
	/** Without an answer (no reception) the step and what was typed stay. */
	const submitting: SubmitFunction = async (input) => {
		busy = true;
		stepping = true;
		const inviting = data.step === 'invite';
		const done = await kept({ lost: inviting ? m.invite_unanswered : undefined })(input);
		return async (answer) => {
			await done?.(answer);
			busy = false;
			stepping = false;
			// The step may have changed under the pressed button.
			if (!inviting && answer.result.type === 'failure') {
				await tick();
				const wrong = document.querySelector<HTMLElement>('.step-tag [aria-invalid="true"]');
				(wrong ?? heading)?.focus();
			}
			if (inviting && answer.result.type !== 'error') {
				await refocus(() => document.getElementById(INVITE_OUTCOME));
			}
		};
	};

	const title = $derived.by(() => {
		switch (data.step) {
			case 'household':
				return data.restarted ? m.onboarding_name_title_replay() : m.onboarding_welcome_title();
			case 'name':
				return data.restarted
					? m.onboarding_name_title_replay()
					: m.onboarding_name_title({ household: data.household?.name ?? '' });
			case 'town':
				return m.onboarding_town_title();
			case 'home':
				return m.onboarding_home_title();
			case 'new_home':
				return m.onboarding_new_home_title();
			case 'invite':
				return m.onboarding_invite_title();
			case 'device':
				return m.onboarding_device_title();
		}
	});
</script>

<svelte:head>
	<title>{title} · {m.app_name()}</title>
</svelte:head>

<header class="setup-band">
	<span class="setup-brand"><HouseKey />{m.app_name()}</span>
	<!-- A replay offers the way back instead of signing out, which is under
	     Settings > Account anyway, so the band keeps to one line. -->
	{#if data.restarted}
		<form method="POST" action="?/finish">
			<button type="submit" class="link" onclick={guardExit}>
				{m.onboarding_back_to_app()}
			</button>
		</form>
	{:else}
		<form method="POST" action="/logout">
			<button type="submit" class="link">{m.nav_sign_out()}</button>
		</form>
	{/if}
</header>

<KeyRing {tags} current={data.step} saved={data.saved} />

<main class="setup">
	<section class="step-tag" aria-labelledby="step-title" oninput={() => (dirty = true)}>
		<p class="step-count">
			{m.onboarding_step_count({ current: String(index + 1), total: String(data.steps.length) })}
		</p>
		<h1 id="step-title" tabindex="-1" bind:this={heading}>{title}</h1>
		{#if data.restarted && index === 0}
			<p class="replay-note">{m.onboarding_replay_note()}</p>
		{/if}
		{#if pendingLeave}
			<div class="unsaved-slip" bind:this={unsavedSlip}>
				<p role="alert">{m.onboarding_unsaved_title()}</p>
				<div class="unsaved-actions">
					<button type="button" class="secondary" onclick={stay}>
						{m.onboarding_unsaved_stay()}
					</button>
					<button type="button" class="link" onclick={() => pendingLeave?.()}>
						{m.onboarding_unsaved_leave()}
					</button>
				</div>
			</div>
		{/if}
		{#if data.restarted && other && data.step === 'town'}
			<p class="shared-note">{m.onboarding_shared_change({ name: other.name })}</p>
		{/if}

		{#if data.step === 'household'}
			{#if data.leftNote}<p class="left-note" role="status">{data.leftNote}</p>{/if}
			{#if data.invitation}
				<InvitationCard
					invitation={data.invitation}
					error={form && 'invitationError' in form ? String(form.invitationError) : null}
				/>
			{:else if form && 'invitationError' in form}
				<p class="error" role="alert">{form.invitationError}</p>
			{/if}
			<p class="why">
				{data.members.length >= 2 ? m.onboarding_intro_full() : m.onboarding_intro()}
			</p>
			<form method="POST" action="?step=household&/household" use:enhance={submitting}>
				<div class="field">
					<label for="display-name">{m.onboarding_display_name_label()}</label>
					<input
						id="display-name"
						name="display_name"
						value={values.display_name ?? data.displayName}
						maxlength="100"
						autocomplete="given-name"
						aria-invalid={nameError !== null}
						aria-describedby="display-name-hint{nameError ? ' display-name-error' : ''}"
					/>
					<p class="hint muted small" id="display-name-hint">{m.onboarding_display_name_hint()}</p>
					{#if nameError}<p class="error" role="alert" id="display-name-error">{nameError}</p>{/if}
				</div>
				{#if data.askPlace}
					<fieldset class="picks">
						<legend>{m.onboarding_place_title()}</legend>
						<label class="checkbox pick">
							<input
								type="radio"
								name="place"
								value="looking"
								defaultChecked={(values.place ?? data.place) === 'looking'}
							/>
							<span>
								<strong>{m.onboarding_place_looking()}</strong>
								<span class="muted small">
									{data.newHome
										? m.onboarding_place_looking_undo({ address: data.newHome.address })
										: m.onboarding_place_looking_hint()}
								</span>
							</span>
						</label>
						<label class="checkbox pick">
							<input
								type="radio"
								name="place"
								value="found"
								defaultChecked={(values.place ?? data.place) === 'found'}
							/>
							<span>
								<strong>{m.onboarding_place_found()}</strong>
								<span class="muted small">{m.onboarding_place_found_hint()}</span>
							</span>
						</label>
					</fieldset>
				{/if}
				{#if formError}<p class="error" role="alert">{formError}</p>{/if}
				{@render actions(m.onboarding_continue())}
			</form>
			{#if !data.household}
				<p class="muted small join">{m.onboarding_join_hint()}</p>
			{/if}
		{:else if data.step === 'name'}
			<p class="why">{m.onboarding_name_why()}</p>
			<form method="POST" action="?step=name&/name" use:enhance={submitting}>
				<div class="field">
					<label for="display-name">{m.onboarding_display_name_label()}</label>
					<input
						id="display-name"
						name="display_name"
						value={values.display_name ?? data.displayName}
						maxlength="100"
						autocomplete="given-name"
						required
						aria-invalid={nameError !== null}
						aria-describedby="display-name-hint{nameError ? ' display-name-error' : ''}"
					/>
					<p class="hint muted small" id="display-name-hint">{m.onboarding_display_name_hint()}</p>
					{#if nameError}<p class="error" role="alert" id="display-name-error">{nameError}</p>{/if}
				</div>
				{#if formError}<p class="error" role="alert">{formError}</p>{/if}
				{@render actions(m.onboarding_continue())}
			</form>
		{:else if data.step === 'town'}
			<p class="why">{m.onboarding_town_why()}</p>
			{#if data.areas.length > 1}
				<p class="hint muted small">
					{m.onboarding_town_first_of({ area: data.areas[0], count: String(data.areas.length) })}
					<a href={resolve('/(app)/search/areas')}>{m.onboarding_town_areas_link()}</a>.
				</p>
			{/if}
			<form method="POST" action="?step=town&/town" use:enhance={submitting}>
				<input type="hidden" name="town_id" value={picked?.id ?? ''} />
				<div class="field">
					<label for="town-name">{m.onboarding_town_label()}</label>
					<TownPicker
						id="town-name"
						bind:value={townName}
						invalid={townErrors.name || (townErrors.center && values.center === '')}
						nonetext={m.onboarding_town_none()}
						pickonleave
						describedby="town-hint{townErrors.name || townErrors.center ? ' town-error' : ''}"
						onpick={(town: Town) => {
							picked = town;
						}}
						ontype={() => {
							if (picked && townName !== picked.name) picked = null;
						}}
					/>
					<p class="hint muted small" id="town-hint" aria-live="polite">
						{#if picked}
							{pickedLandlords.length > 0
								? m.onboarding_town_sources_landlords({
										municipality: picked.municipality,
										landlords: pickedLandlords.join(', ')
									})
								: m.onboarding_town_sources()}
						{:else if data.currentSources && townName === data.areas[0]}
							<!-- The saved town, unchanged: what it fetches from now. -->
							{m.onboarding_town_current({
								sources: listSources([
									...(data.currentSources.qasa ? ['Qasa'] : []),
									'Boio',
									...data.currentSources.landlords
								])
							})}
						{:else}
							{m.onboarding_town_hint()}
						{/if}
					</p>
					{#if townErrors.name}<p class="error" role="alert" id="town-error">
							{m.area_error_name()}
						</p>{/if}
					{#if townErrors.center && !picked && values.center === ''}<p
							class="error"
							role="alert"
							id="town-error"
						>
							{m.onboarding_town_pick()}
						</p>{/if}
				</div>
				{#if askCenter}
					<div class="field">
						<label for="town-center">{m.area_center_label()}</label>
						<input
							id="town-center"
							name="center"
							bind:value={typedCenter}
							inputmode="decimal"
							placeholder="55.5565, 14.3532"
							aria-invalid={townErrors.center}
							aria-describedby="center-hint{townErrors.center ? ' center-error' : ''}"
						/>
						<p class="hint muted small" id="center-hint">{m.area_center_hint()}</p>
						{#if townErrors.center && values.center !== ''}<p
								class="error"
								role="alert"
								id="center-error"
							>
								{m.area_error_center()}
							</p>{/if}
					</div>
				{:else if !picked}
					<button type="button" class="link not-listed" onclick={showCenter}>
						{m.onboarding_town_not_listed()}
					</button>
				{/if}
				{#if formError}<p class="error" role="alert">{formError}</p>{/if}
				{@render actions(m.onboarding_continue())}
			</form>
		{:else if data.step === 'home'}
			<p class="why">{m.onboarding_home_why()}</p>
			{#if data.describe}
				<DescribeWishes mode="fill" folded class="describe-row" onapply={applyDescribed} />
			{/if}
			<form method="POST" action="?step=home&/home" use:enhance={submitting} bind:this={homeForm}>
				{#each [...visitorWeights, ...describedHidden] as [name, value] (name)}
					<input type="hidden" {name} {value} />
				{/each}
				<div class="home-fields">
					<div class="field">
						<label for="rent-max">{m.settings_rent_max()}</label>
						<input
							id="rent-max"
							name="rent_max"
							inputmode="numeric"
							autocomplete="off"
							value={values.rent_max ?? data.wishes?.rentMax ?? data.preferences?.rent_max ?? ''}
							required
							aria-invalid={Boolean(homeErrors.rent_max)}
							aria-describedby="rent-hint{homeErrors.rent_max ? ' rent-error' : ''}"
						/>
						<p class="hint muted small" id="rent-hint">{m.onboarding_rent_hint()}</p>
						{#if homeErrors.rent_max}<p class="error" role="alert" id="rent-error">
								{m.onboarding_error_rent()}
							</p>{/if}
					</div>
					<div class="field">
						<label for="rooms-min">{m.settings_rooms_min()}</label>
						<input
							id="rooms-min"
							name="rooms_min"
							inputmode="numeric"
							autocomplete="off"
							value={values.rooms_min ?? data.wishes?.roomsMin ?? data.preferences?.rooms_min ?? ''}
							required
							aria-invalid={Boolean(homeErrors.rooms_min)}
							aria-describedby={homeErrors.rooms_min ? 'rooms-error' : undefined}
						/>
						{#if homeErrors.rooms_min}<p class="error" role="alert" id="rooms-error">
								{m.onboarding_error_rooms()}
							</p>{/if}
					</div>
				</div>
				<div class="field">
					<label for="move-in">{m.settings_move_in()}</label>
					<input
						id="move-in"
						name="target_move_in"
						type="date"
						value={values.target_move_in ?? data.preferences?.target_move_in ?? ''}
						aria-invalid={Boolean(homeErrors.target_move_in)}
						aria-describedby="move-in-hint{homeErrors.target_move_in ? ' move-in-error' : ''}"
					/>
					<p class="hint muted small" id="move-in-hint">{m.onboarding_move_in_hint()}</p>
					{#if homeErrors.target_move_in}<p class="error" role="alert" id="move-in-error">
							{m.onboarding_error_move_in()}
						</p>{/if}
				</div>
				<fieldset class="picks">
					<legend>{m.settings_second_hand()}</legend>
					<input type="hidden" name="second_hand_min_months" value={minMonths} />
					{#each ['yes', 'min_months', 'no'] as const as option (option)}
						<label class="checkbox pick">
							<input
								type="radio"
								name="second_hand"
								value={option}
								defaultChecked={secondHand === option}
							/>
							<strong>{secondHandLabel[option]()}</strong>
						</label>
					{/each}
				</fieldset>
				{#if visitorWeights.length > 0}
					<p class="hint muted small">{m.onboarding_weights_kept()}</p>
				{/if}
				{#if homeErrorElsewhere}<p class="error" role="alert">{m.error_generic()}</p>{/if}
				{#if formError}<p class="error" role="alert">{formError}</p>{/if}
				{@render actions(m.onboarding_continue())}
			</form>
		{:else if data.step === 'new_home'}
			<p class="why">{m.onboarding_new_home_why()}</p>
			<form method="POST" action="?step=new_home&/new_home" use:enhance={submitting}>
				<div class="field">
					<label for="new-address">{m.onboarding_new_home_address()}</label>
					<input
						id="new-address"
						name="address"
						value={values.address ?? data.newHome?.address ?? ''}
						maxlength={MAX_ADDRESS_CHARS}
						autocomplete="off"
						required
						aria-invalid={Boolean(newHomeErrors.address)}
						aria-describedby="new-address-hint{newHomeErrors.address ? ' new-address-error' : ''}"
					/>
					<p class="hint muted small" id="new-address-hint">
						{m.onboarding_new_home_address_hint()}
					</p>
					{#if newHomeErrors.address}<p class="error" role="alert" id="new-address-error">
							{m.onboarding_error_address()}
						</p>{/if}
				</div>
				<div class="field">
					<label for="new-move-in">{m.onboarding_new_home_move_in()}</label>
					<input
						id="new-move-in"
						name="move_in_on"
						type="date"
						value={values.move_in_on ?? data.newHome?.move_in_on ?? ''}
						aria-invalid={Boolean(newHomeErrors.move_in_on)}
						aria-describedby="new-move-in-hint{newHomeErrors.move_in_on
							? ' new-move-in-error'
							: ''}"
						oninput={(event) => (typedMoveIn = event.currentTarget.value)}
					/>
					<p class="hint muted small" id="new-move-in-hint">{m.onboarding_new_home_date_hint()}</p>
					<div role="status">
						{#if moveInPast}<p>{m.onboarding_new_home_date_past()}</p>{/if}
					</div>
					{#if newHomeErrors.move_in_on}<p class="error" role="alert" id="new-move-in-error">
							{m.onboarding_error_move_in()}
						</p>{/if}
				</div>
				{#if formError}<p class="error" role="alert">{formError}</p>{/if}
				{@render actions(m.onboarding_continue())}
			</form>
		{:else if data.step === 'invite'}
			{#if other}
				<p class="why">
					{other.waiting
						? m.onboarding_invite_waiting({ name: other.name })
						: m.onboarding_invite_member({ name: other.name })}
				</p>
				{#if other.waiting}
					<div>
						<WaitingInvite
							member={other}
							emailed={other.waiting.emailed}
							problem={form && 'emailWarning' in form ? String(form.emailWarning) : formError}
							sent={form && 'inviteSent' in form ? String(form.inviteSent) : null}
							query="step=invite&"
						/>
					</div>
				{/if}
				<a class="button" href="{resolve('/onboarding')}?step=device">{m.onboarding_continue()}</a>
				<!-- The household is full: nothing to skip, so only the way back. -->
				{@render secondary(false)}
			{:else if data.pendingInvite}
				<p class="why">{m.onboarding_invite_pending({ email: data.pendingInvite.email })}</p>
				{#if formError}
					<p class="error" role="alert" tabindex="-1" id={INVITE_OUTCOME}>{formError}</p>
				{/if}
				<form method="POST" action="?step=invite&/cancel" use:enhance={submitting}>
					<input type="hidden" name="id" value={data.pendingInvite.id} />
					<button type="submit" class="link withdraw" disabled={busy}>
						{m.household_cancel_invitation()}
					</button>
				</form>
				<a class="button" href="{resolve('/onboarding')}?step=device">{m.onboarding_continue()}</a>
				{@render secondary(false)}
			{:else}
				{#if form && 'withdrawn' in form}
					<p class="success" role="status" tabindex="-1" id={INVITE_OUTCOME}>{form.withdrawn}</p>
				{/if}
				<p class="why">{m.household_invite_intro()}</p>
				<form method="POST" action="?step=invite&/invite" use:enhance={submitting}>
					<div class="field">
						<label for="invite-email">{m.household_invite_email_label()}</label>
						<input
							id="invite-email"
							name="email"
							type="email"
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							defaultValue={values.email ?? ''}
							required
							aria-invalid={formError ? true : undefined}
							aria-describedby={formError ? INVITE_OUTCOME : undefined}
						/>
					</div>
					{#if formError}
						<p class="error" role="alert" tabindex="-1" id={INVITE_OUTCOME}>{formError}</p>
					{/if}
					<div class="step-actions">
						<button type="submit" disabled={busy}>
							{busy ? m.household_sending() : m.household_invite_send()}
						</button>
						<!-- Also for who moves alone, so it is a button and not a small "Skip". -->
						<a class="button secondary" href="{resolve('/onboarding')}?step=device">
							{m.onboarding_invite_skip()}
						</a>
						{@render secondary(false)}
					</div>
				</form>
			{/if}
		{:else if data.step === 'device'}
			{#if invited}<p class="success" role="status">{invited}</p>{/if}
			<p class="why">{finish.why}</p>
			<DeviceStep why={finish.push} />
			<form method="POST" action="?step=device&/finish" use:enhance={submitting}>
				{#if formError}<p class="error" role="alert">{formError}</p>{/if}
				{@render actions(data.restarted ? m.onboarding_back_to_app() : finish.button)}
			</form>
		{/if}
	</section>

	{#if data.restarted}
		<!-- The way out again at the bottom, in thumb reach on a phone. -->
		<form method="POST" action="?/finish" class="replay-exit">
			<button type="submit" class="link" onclick={guardExit}>
				{m.onboarding_back_to_app()}
			</button>
		</form>
	{/if}

	{#if data.step === 'household' && !data.household}
		<div class="leave">
			<DeleteAccount
				action="?/deleteAccount"
				error={form && 'deleteError' in form ? String(form.deleteError) : null}
			/>
		</div>
	{/if}
</main>

<FailureSlip />

{#snippet actions(label: string)}
	<div class="step-actions">
		<button type="submit" disabled={busy} onmousedown={keepStill} onclick={leaveField}>
			{busy ? m.autosave_saving() : label}
		</button>
		{@render secondary()}
	</div>
{/snippet}

{#snippet secondary(offerSkip = true)}
	<span class="step-links">
		{#if back}<a class="back" href="{resolve('/onboarding')}?step={back}">
				{m.onboarding_back()}
			</a>{/if}
		{#if skip && offerSkip}<a class="skip" href="{resolve('/onboarding')}?step={skip}">
				{m.onboarding_skip()}
			</a>{/if}
	</span>
{/snippet}

<style>
	:global(:root:has(main.setup)) {
		background: var(--color-bg);
	}

	/* The shell's bar, without tabs: the brand, and the rule the tags hang from */
	.setup-band {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0 1rem;
		padding: 0.85rem max(0.75rem, env(safe-area-inset-right)) 0.6rem
			max(0.75rem, env(safe-area-inset-left));
		background: var(--color-shell);
		color: var(--color-shell-text);
		border-bottom: 4px solid var(--color-rule);
	}

	.setup-band form {
		margin: 0;
	}

	/* The shell's ring, as in the app header: the accent is the bar's own
	   colour in light schemes, so a focused link would show no ring. */
	.setup-band :focus-visible {
		outline-color: var(--color-shell-text);
	}

	/* What was lost is said at the top: at the bottom it would cover the button to press again. */
	main.setup ~ :global(.failure-slip) {
		top: calc(env(safe-area-inset-top) + 0.75rem);
		bottom: auto;
	}

	.replay-note,
	.shared-note {
		margin: 0;
		color: var(--color-muted);
	}

	/* Unsaved changes: a full slip, as warnings are drawn elsewhere. */
	.unsaved-slip {
		display: grid;
		gap: 0.5rem;
		padding: 0.75rem;
		border: 1px solid var(--color-error);
		border-radius: var(--radius);
		background: var(--color-warn-tint);
	}

	.unsaved-slip p {
		margin: 0;
	}

	.unsaved-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.unsaved-actions button.link {
		min-height: 2.75rem;
	}

	.replay-exit {
		display: flex;
		justify-content: center;
		margin: 1rem 0 0;
	}

	.replay-exit button.link {
		min-height: 2.75rem;
		color: var(--color-muted);
	}

	.setup-band button.link {
		color: var(--color-shell-muted);
		font-size: 0.875rem;
		min-height: 2.75rem;
		padding: 0 0.25rem;
	}

	.setup-brand {
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 1.25rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
	}

	.setup-brand :global(.house-key) {
		width: 2.1rem;
		height: auto;
	}

	main.setup {
		max-width: 30rem;
		margin: 0 auto;
		padding: 1rem max(0.75rem, env(safe-area-inset-right)) 3rem
			max(0.75rem, env(safe-area-inset-left));
	}

	/* The step is one large key tag: chamfered top corners, a punched hole,
	   the step count above a dashed perforation, then the question. The
	   shape is a layer behind, so the town list can reach past its edge. */
	.step-tag {
		--cut: 1.1rem;
		--hole: 0.38rem;
		--hole-y: 1.2rem;
		position: relative;
		isolation: isolate;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		padding: 2.1rem 1.25rem 1.5rem;
	}

	.step-tag::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		background:
			radial-gradient(
				circle at 50% var(--hole-y),
				#0000 calc(var(--hole) + 0.5px),
				var(--color-keyline) calc(var(--hole) + 1px) calc(var(--hole) + 2px),
				#0000 calc(var(--hole) + 2.5px)
			),
			linear-gradient(
				135deg,
				#0000 calc(var(--cut) - 1px),
				var(--color-keyline) calc(var(--cut) - 1px) calc(var(--cut) + 0.5px),
				#0000 calc(var(--cut) + 0.5px)
			),
			linear-gradient(
				225deg,
				#0000 calc(var(--cut) - 1px),
				var(--color-keyline) calc(var(--cut) - 1px) calc(var(--cut) + 0.5px),
				#0000 calc(var(--cut) + 0.5px)
			),
			var(--color-surface);
		background-origin: border-box;
		mask:
			linear-gradient(135deg, #0000 var(--cut), #000 0),
			linear-gradient(225deg, #0000 var(--cut), #000 0),
			radial-gradient(
				circle at 50% var(--hole-y),
				#0000 var(--hole),
				#000 calc(var(--hole) + 0.5px)
			);
		mask-composite: intersect;
	}

	.step-count {
		margin: 0 -1.25rem;
		padding: 0 1.25rem 0.6rem;
		border-bottom: 2px dashed var(--color-border);
		text-align: center;
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.8rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	h1 {
		outline: none;
		overflow-wrap: anywhere;
		margin: 0.25rem 0 0;
		font-size: 2rem;
		line-height: 1.15;
		text-wrap: balance;
	}

	.why {
		margin: 0;
		max-width: 60ch;
	}

	form {
		display: grid;
		gap: 0.9rem;
		margin: 0.25rem 0 0;
	}

	.field input {
		min-height: 2.75rem;
	}

	.home-fields {
		display: grid;
		/* One column when the text is large. */
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr));
		gap: 0.75rem;
	}

	.hint {
		margin: 0;
	}

	/* Answers to pick one of: each a row to tap, not a box within the card. */
	.picks {
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		border: 0;
		background: none;
	}

	.picks legend {
		margin-bottom: 0.5rem;
		padding: 0;
	}

	.pick {
		align-items: center;
		gap: 0.75rem;
		min-height: 2.75rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		cursor: pointer;
	}

	.pick:has(:checked) {
		border-color: var(--color-keyline);
	}

	.pick input {
		flex: none;
		margin: 0;
	}

	.pick > span {
		display: grid;
		gap: 0.1rem;
	}

	.step-tag :global(.describe-row) {
		padding: 0 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.step-tag :global(.describe-row[open]) {
		padding-bottom: 0.75rem;
	}

	.step-tag :global(.describe-row summary) {
		padding-block: 0.6rem;
		cursor: pointer;
	}

	.not-listed {
		min-height: 2.75rem;
		justify-self: start;
		font-size: 0.875rem;
	}

	.step-actions {
		display: grid;
		gap: 0.5rem;
		margin-top: 0.35rem;
	}

	.step-actions button,
	.step-actions a.button,
	.step-tag > a.button {
		width: 100%;
		min-height: 3rem;
	}

	/* A link has no centred label of its own, as a button has. */
	.step-actions a.button,
	.step-tag > a.button {
		display: grid;
		place-content: center;
	}

	.step-tag > .success {
		margin: 0;
	}

	button.link.withdraw {
		min-height: 2.75rem;
	}

	.step-links {
		display: flex;
		gap: 1rem;
	}

	.step-links a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	/* "Skip" stays on the right, alone or not. */
	.step-links .skip {
		margin-left: auto;
	}

	.left-note {
		margin: 0;
		padding: 0.55rem 0.75rem;
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.join {
		margin: 0;
	}

	.leave {
		margin-top: 1.25rem;
	}
</style>
