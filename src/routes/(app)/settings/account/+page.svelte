<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import DeleteAccount from '#lib/account/DeleteAccount.svelte';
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
</script>

<svelte:head>
	<title>{m.settings_nav_account()} · {m.settings_title()} · {m.app_name()}</title>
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

<details
	class="card password"
	open={Boolean(passwordProblem) || (form && 'passwordSaved' in form) || undefined}
>
	<summary>
		<h2>{m.password_title()}</h2>
		<span class="badge muted">{m.password_optional()}</span>
	</summary>
	<p class="muted">{m.password_intro()}</p>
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

<form method="POST" action="/logout" class="sign-out">
	<button type="submit" class="secondary">{m.nav_sign_out()}</button>
</form>

<DeleteAccount
	action="?/deleteAccount"
	householdName={data.household.name}
	alone={data.memberCount <= 1}
	error={form && 'deleteError' in form ? form.deleteError : null}
/>
