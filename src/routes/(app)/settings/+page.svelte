<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { PASSWORD_MIN_LENGTH } from '#lib/password.ts';
	import PushSettings from '#lib/push/PushSettings.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let prefs = $derived(data.preferences);
	let errors = $derived<Record<string, boolean | undefined>>(
		(form && 'errors' in form && form.errors) || {}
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

	/** The value the user typed if saving failed, otherwise the stored value. */
	function value(name: string, stored: string | number | null): string {
		const typed = form && 'values' in form ? form.values?.[name] : undefined;
		return typed ?? (stored === null ? '' : String(stored));
	}
</script>

<svelte:head>
	<title>{m.settings_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.settings_title()}</h1>
<p class="muted">{m.settings_personal_note()}</p>

{#if data.saved && !form}<p role="status" class="success">{m.settings_saved()}</p>{/if}
{#if form && 'saveFailed' in form}<p class="error" role="alert">{m.error_generic()}</p>{/if}
{#if form && 'errors' in form && !('saveFailed' in form)}<p class="error" role="alert">
		{m.settings_invalid()}
	</p>{/if}

<!-- A plain form post (no enhance): saving reloads the page so a language change applies everywhere. -->
<form method="POST" action="?/save" class="settings">
	<fieldset>
		<legend>{m.settings_profile()}</legend>
		<label>
			{m.settings_display_name()}
			<input
				name="display_name"
				value={value('display_name', data.profile.display_name)}
				maxlength="100"
				aria-invalid={errors.display_name}
			/>
		</label>
		<label>
			{m.settings_language()}
			<select name="language" value={value('language', data.profile.language)}>
				<option value="sv">{m.language_sv()}</option>
				<option value="en">{m.language_en()}</option>
			</select>
		</label>
	</fieldset>

	<fieldset>
		<legend>{m.settings_search()}</legend>
		<div class="row">
			<label>
				{m.settings_rent_min()}
				<input
					type="number"
					name="rent_min"
					min="0"
					step="100"
					value={value('rent_min', prefs.rent_min)}
					aria-invalid={errors.rent_min}
					required
				/>
			</label>
			<label>
				{m.settings_rent_max()}
				<input
					type="number"
					name="rent_max"
					min="0"
					step="100"
					value={value('rent_max', prefs.rent_max)}
					aria-invalid={errors.rent_max}
					required
				/>
			</label>
		</div>
		<label>
			{m.settings_over_budget()}
			<input
				type="number"
				name="over_budget_pct"
				min="0"
				max="100"
				value={value('over_budget_pct', prefs.over_budget_pct)}
				aria-invalid={errors.over_budget_pct}
				required
			/>
		</label>
		<label class="checkbox">
			<input
				type="checkbox"
				name="include_utilities"
				checked={form && 'values' in form && form.values
					? form.values.include_utilities === 'on'
					: prefs.include_utilities}
			/>
			{m.settings_include_utilities()}
		</label>
		<label>
			{m.settings_radius()}
			<input
				type="number"
				name="radius_km"
				min="0.5"
				max="200"
				step="0.5"
				value={value('radius_km', prefs.radius_km)}
				aria-invalid={errors.radius_km}
				required
			/>
		</label>
		<div class="row">
			<label>
				{m.settings_rooms_min()}
				<input
					type="number"
					name="rooms_min"
					min="1"
					max="20"
					value={value('rooms_min', prefs.rooms_min)}
					aria-invalid={errors.rooms_min}
					required
				/>
			</label>
			<label>
				{m.settings_rooms_max()}
				<input
					type="number"
					name="rooms_max"
					min="1"
					max="20"
					value={value('rooms_max', prefs.rooms_max)}
					aria-invalid={errors.rooms_max}
					required
				/>
			</label>
		</div>
		<label>
			{m.settings_move_in()}
			<input
				type="date"
				name="target_move_in"
				value={value('target_move_in', prefs.target_move_in)}
				aria-invalid={errors.target_move_in}
			/>
		</label>
	</fieldset>

	<fieldset>
		<legend>{m.settings_alerts()}</legend>
		<label>
			{m.settings_threshold()}
			<input
				type="number"
				name="alert_threshold"
				min="0"
				max="100"
				value={value('alert_threshold', prefs.alert_threshold)}
				aria-invalid={errors.alert_threshold}
				required
			/>
		</label>
		<div class="row">
			<label>
				{m.settings_quiet_start()}
				<input
					type="time"
					name="quiet_hours_start"
					value={value('quiet_hours_start', prefs.quiet_hours_start.slice(0, 5))}
					aria-invalid={errors.quiet_hours_start}
					required
				/>
			</label>
			<label>
				{m.settings_quiet_end()}
				<input
					type="time"
					name="quiet_hours_end"
					value={value('quiet_hours_end', prefs.quiet_hours_end.slice(0, 5))}
					aria-invalid={errors.quiet_hours_end}
					required
				/>
			</label>
		</div>
		<p class="muted">{m.settings_quiet_note()}</p>
	</fieldset>

	<button type="submit">{m.settings_save()}</button>
</form>

<PushSettings
	vapidPublicKey={data.vapidPublicKey}
	testResult={form && 'testResult' in form ? (form.testResult ?? null) : null}
/>

<section class="card">
	<h2>{m.password_title()}</h2>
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
		<label>
			{m.password_new()}
			<input
				type="password"
				name="password"
				autocomplete="new-password"
				minlength={PASSWORD_MIN_LENGTH}
				aria-invalid={passwordProblem === 'too_short' ||
					passwordProblem === 'too_long' ||
					passwordProblem === 'weak'}
				required
			/>
		</label>
		<label>
			{m.password_confirm()}
			<input
				type="password"
				name="password_confirm"
				autocomplete="new-password"
				aria-invalid={passwordProblem === 'mismatch'}
				required
			/>
		</label>
		{#if passwordProblem}<p class="error" role="alert">
				{passwordMessages[passwordProblem]()}
			</p>{/if}
		{#if form && 'passwordSaved' in form}<p role="status" class="success">
				{m.password_saved()}
			</p>{/if}
		<button type="submit">{m.password_save()}</button>
	</form>
</section>
