<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import DeleteAccount from '#lib/account/DeleteAccount.svelte';
	import type { WizardStep } from '#lib/onboarding.ts';
	import { formatPhone } from '#lib/contact.ts';
	import { PASSWORD_MIN_LENGTH } from '#lib/password.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The profile saves as each field changes; a new language reloads the page
	// so it applies everywhere.
	const profileSave = new Autosave({
		onResult: (result) => {
			if (result.type !== 'redirect') return false;
			location.assign(result.location);
			return true;
		}
	});

	/** The latest answer: from this visit's saves, or from a form post without JavaScript. */
	let profileAnswer = $derived<Record<string, unknown> | null | undefined>(
		profileSave.answer === undefined ? form : profileSave.answer
	);
	const contactSave = new Autosave();
	let contactAnswer = $derived<Record<string, unknown> | null | undefined>(
		contactSave.answer === undefined ? form : contactSave.answer
	);
	let contactProblem = $derived(
		contactAnswer && 'contactProblem' in contactAnswer ? contactAnswer.contactProblem : null
	);
	let passwordProblem = $derived(form && 'passwordProblem' in form ? form.passwordProblem : null);

	const passwordMessages = {
		too_short: () => m.password_too_short({ min: PASSWORD_MIN_LENGTH }),
		too_long: () => m.password_too_long(),
		mismatch: () => m.password_mismatch(),
		same: () => m.password_same(),
		weak: () => m.password_weak(),
		reauthenticate: () => m.password_reauthenticate(),
		failed: () => m.error_generic()
	};

	/** The value typed if a post without JavaScript failed, otherwise the stored one. */
	function value(name: string, stored: string | null): string {
		const typed = form && 'values' in form ? form.values?.[name] : undefined;
		return typed ?? stored ?? '';
	}

	// The profile form reloads the page; drop the flag so a refresh doesn't repeat it.
	let profileSaved = $state(false);
	afterNavigate(() => {
		if (page.url.searchParams.has('profile_saved')) {
			profileSaved = true;
			void replaceState(resolve('/(app)/settings/account'), page.state);
		}
	});

	let showPasswords = $state(false);

	// From "Forgot password?" on the sign-in page: straight to the new password.
	let choosePassword = $state(false);
	let newPassword: HTMLInputElement | undefined = $state();
	afterNavigate(() => {
		if (page.url.searchParams.get('password') !== 'new') return;
		choosePassword = true;
		void replaceState(resolve('/(app)/settings/account'), page.state);
	});
	$effect(() => {
		if (!choosePassword) return;
		const opened = setTimeout(() => newPassword?.focus());
		return () => clearTimeout(opened);
	});

	// Back from a replay of the setup steps: say it is done, once.
	let replayDone = $state(false);
	afterNavigate(() => {
		if (page.url.searchParams.has('replay_done')) {
			replayDone = true;
			void replaceState(resolve('/(app)/settings/account'), page.state);
		}
	});

	const stepLabels: Record<WizardStep, () => string> = {
		household: m.onboarding_tag_household,
		name: m.onboarding_tag_name,
		town: m.onboarding_tag_town,
		home: m.onboarding_tag_home,
		new_home: m.onboarding_tag_new_home,
		invite: m.onboarding_tag_invite,
		device: m.onboarding_tag_device
	};

	let emailProblem = $derived(form && 'emailProblem' in form ? form.emailProblem : null);
	let emailSent = $derived(form && 'emailSent' in form ? form.emailSent : null);
	/** Where a confirmation link brought the member back: both opened, or one of two. */
	let emailStep = $state<'changed' | 'confirm_other' | null>(null);
	afterNavigate(() => {
		const step = page.url.searchParams.get('email');
		if (step === 'changed' || step === 'confirm_other') {
			emailStep = step;
			void replaceState(resolve('/(app)/settings/account'), page.state);
		}
	});
	/** The new address still waiting for its links (none once both are opened). */
	let pendingEmail = $derived(emailSent ?? data.pendingEmail);

	const emailMessages = {
		invalid: () => m.error_invalid_email(),
		same: () => m.email_change_same(),
		taken: () => m.email_change_taken(),
		rate_limit: () => m.login_error_rate_limit(),
		not_authorized: () => m.email_change_not_authorized(),
		failed: () => m.error_generic()
	};
</script>

<svelte:head>
	<title>{m.settings_nav_account()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.settings_nav_account()}</h1>

<section class="card" aria-labelledby="profile-title">
	<h2 id="profile-title">{m.settings_profile()}</h2>
	<!-- Saves on its own; a new language reloads the page so it applies everywhere. -->
	<form
		method="POST"
		action="?/profile"
		use:enhance={profileSave.submit}
		{@attach profileSave.form}
	>
		<div class="field">
			<label for="f-display_name">{m.settings_display_name()}</label>
			<input
				id="f-display_name"
				name="display_name"
				defaultValue={value('display_name', data.profile.display_name)}
				maxlength="100"
				autocomplete="nickname"
				aria-invalid={profileAnswer && 'profileInvalid' in profileAnswer ? true : undefined}
			/>
		</div>
		<div class="field">
			<label for="f-language">{m.settings_language()}</label>
			<select
				id="f-language"
				name="language"
				defaultValue={value('language', data.profile.language)}
				aria-describedby="language-hint"
			>
				<option value="sv">{m.language_sv()}</option>
				<option value="en">{m.language_en()}</option>
			</select>
			<p class="muted small" id="language-hint">{m.settings_language_hint()}</p>
		</div>
		{#if profileAnswer && 'profileInvalid' in profileAnswer}<p class="error" role="alert">
				{m.settings_profile_invalid()}
			</p>{/if}
		<SaveState
			save={profileSave}
			idle={profileSaved ? m.settings_profile_saved() : m.autosave_idle()}
		/>
		<noscript>
			<button type="submit" class="secondary">{m.settings_profile_save()}</button>
		</noscript>
	</form>
</section>

{#if data.contact}
	<section class="card" id="contact" aria-labelledby="contact-title">
		<h2 id="contact-title">{m.contact_title()}</h2>
		<p class="muted">{m.contact_intro()}</p>
		<form
			method="POST"
			action="?/contact"
			use:enhance={contactSave.submit}
			{@attach contactSave.form}
			novalidate
		>
			<div class="field">
				<label for="f-phone">{m.contact_phone()}</label>
				<input
					id="f-phone"
					type="tel"
					name="phone"
					autocomplete="tel"
					maxlength="30"
					defaultValue={value('phone', data.contact.phone && formatPhone(data.contact.phone))}
					aria-invalid={contactProblem ? true : undefined}
					aria-describedby={contactProblem ? 'phone-error' : 'phone-hint'}
				/>
				{#if contactProblem}
					<p class="field-error" id="phone-error" role="alert">
						{contactProblem === 'personnummer'
							? m.contact_phone_personnummer()
							: m.contact_phone_invalid()}
					</p>
				{:else}
					<p class="muted small" id="phone-hint">{m.contact_phone_hint()}</p>
				{/if}
			</div>
			<label class="checkbox">
				<input type="checkbox" name="share_email" defaultChecked={data.contact.share_email} />
				<span class="share-email">{m.contact_share_email({ email: data.profile.email })}</span>
			</label>
			<!-- The card above already says that changes save at once. -->
			<SaveState save={contactSave} idle="" />
			<noscript>
				<button type="submit" class="secondary">{m.contact_save()}</button>
			</noscript>
		</form>
	</section>
{/if}

<!-- Near the top: a phone's top bar has no sign-out. -->
<form method="POST" action="/logout" class="sign-out">
	<button type="submit" class="secondary">{m.nav_sign_out()}</button>
	<button type="submit" class="link" name="everywhere" value="on">
		{m.sign_out_everywhere()}
	</button>
</form>

<details
	class="card collapsible"
	open={Boolean(emailProblem || pendingEmail || emailStep) || undefined}
>
	<summary>
		<h2>{m.email_change_title()}</h2>
		<span class="current-email muted">{data.profile.email}</span>
	</summary>
	<p class="muted">{m.email_change_intro()}</p>
	{#if emailStep === 'changed'}<p role="status" class="success">
			{m.email_change_done({ email: data.profile.email })}
		</p>
	{:else if emailStep === 'confirm_other' && pendingEmail}<p role="status">
			{m.email_change_confirm_other({ email: pendingEmail })}
		</p>
	{:else if pendingEmail}<p role="status">
			{m.email_change_pending({ current: data.profile.email, email: pendingEmail })}
		</p>{/if}
	<form method="POST" action="?/email" use:enhance>
		<div class="field">
			<label for="f-email">{m.email_change_new()}</label>
			<input
				id="f-email"
				type="email"
				name="email"
				defaultValue={value('email', null)}
				autocomplete="email"
				inputmode="email"
				spellcheck="false"
				maxlength="254"
				aria-invalid={emailProblem === 'invalid' ||
					emailProblem === 'same' ||
					emailProblem === 'taken'}
				required
			/>
		</div>
		{#if emailProblem}<p class="error" role="alert">
				{emailMessages[emailProblem]()}
			</p>{/if}
		<button type="submit" class="secondary">
			{pendingEmail ? m.email_change_send_again() : m.email_change_send()}
		</button>
	</form>
</details>

<details
	class="card collapsible"
	data-instant={choosePassword || undefined}
	open={choosePassword ||
		Boolean(passwordProblem) ||
		(form && 'passwordSaved' in form) ||
		undefined}
>
	<summary>
		<h2>{m.password_title()}</h2>
		<span class="badge muted">{m.password_optional()}</span>
	</summary>
	<p class="muted">{choosePassword ? m.password_choose_new() : m.password_intro()}</p>
	<form method="POST" action="?/password" use:enhance>
		<!-- Lets password managers save the password for the right account. -->
		<input
			type="email"
			name="username"
			value={data.profile.email}
			autocomplete="username"
			hidden
			readonly
		/>
		<div class="field">
			<label for="f-password">{m.password_new()}</label>
			<input
				id="f-password"
				bind:this={newPassword}
				type={showPasswords ? 'text' : 'password'}
				name="password"
				autocomplete="new-password"
				minlength={PASSWORD_MIN_LENGTH}
				aria-describedby="password-hint"
				aria-invalid={passwordProblem === 'too_short' ||
					passwordProblem === 'too_long' ||
					passwordProblem === 'weak'}
				required
			/>
			<p class="muted small" id="password-hint">
				{m.password_hint({ min: PASSWORD_MIN_LENGTH })}
			</p>
		</div>
		<div class="field">
			<label for="f-password_confirm">{m.password_confirm()}</label>
			<input
				id="f-password_confirm"
				type={showPasswords ? 'text' : 'password'}
				name="password_confirm"
				autocomplete="new-password"
				aria-invalid={passwordProblem === 'mismatch'}
				required
			/>
		</div>
		<label class="checkbox">
			<input type="checkbox" bind:checked={showPasswords} />
			{m.password_show()}
		</label>
		{#if passwordProblem}<p class="error" role="alert">
				{passwordMessages[passwordProblem]()}
			</p>{/if}
		{#if form && 'passwordSaved' in form}<p role="status" class="success">
				{m.password_saved()}
			</p>{/if}
		<button type="submit" class="secondary">{m.password_save()}</button>
	</form>
</details>

<section class="card restart-onboarding" aria-labelledby="restart-title">
	<h2 id="restart-title">{m.onboarding_restart_title()}</h2>
	<p class="muted">
		{data.founder ? m.onboarding_restart_intro() : m.onboarding_restart_intro_invited()}
	</p>
	{#if replayDone}<p role="status" class="success">{m.onboarding_replay_done_note()}</p>{/if}
	<form method="POST" action="?/restartOnboarding">
		<button type="submit" class="secondary">{m.onboarding_restart_button()}</button>
		<p class="restart-jump muted small">
			{m.onboarding_restart_jump()}
			{#each data.steps.slice(1) as step (step)}
				<button type="submit" class="link" name="step" value={step}>{stepLabels[step]()}</button>
			{/each}
		</p>
	</form>
</section>

<section class="card export-data" aria-labelledby="export-title">
	<h2 id="export-title">{m.export_title()}</h2>
	<p class="muted">{m.export_intro()}</p>
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a file, not a page -->
	<a
		class="button secondary"
		href={resolve('/(app)/settings/account/export.json')}
		download
		data-sveltekit-reload
	>
		{m.export_button()}
	</a>
</section>

<DeleteAccount
	action="?/deleteAccount"
	householdName={data.household.name}
	alone={data.memberCount <= 1}
	error={form && 'deleteError' in form ? form.deleteError : null}
/>

<style>
	/* A long address breaks rather than widening the card. */
	.share-email {
		min-width: 0;
		overflow-wrap: anywhere;
	}
</style>
