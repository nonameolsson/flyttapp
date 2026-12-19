<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate, beforeNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { formatDate, formatNumber, formatRent } from '#lib/listings/labels.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { PASSWORD_MIN_LENGTH } from '#lib/password.ts';
	import type { SettingsErrors, SettingsInput, SettingsProblem } from '#lib/preferences.ts';
	import DeviceSetup from '#lib/push/DeviceSetup.svelte';
	import { rentCutoff } from '#lib/scoring.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const FORM_ID = 'settings-form';
	type Field = keyof SettingsInput;

	let prefs = $derived(data.preferences);
	// Distance counts from the nearest centre of the household's search areas (spec 7.10).
	let areaNames = $derived(data.areas.map((area) => area.name).join(', '));
	let radiusLabel = $derived(
		data.areas.length === 1
			? m.settings_radius({ area: data.areas[0].name })
			: m.settings_radius_nearest()
	);
	// Search and alerts save as each field is set or left; the profile too, and a
	// new language reloads the page so it applies everywhere.
	const save = new Autosave({ refresh: false });
	const profileSave = new Autosave({
		onResult: (result) => {
			if (result.type !== 'redirect') return false;
			location.assign(result.location);
			return true;
		}
	});

	/** The latest answer: from this visit's saves, or from a form post without JavaScript. */
	let answer = $derived<Record<string, unknown> | null | undefined>(
		save.answer === undefined ? form : save.answer
	);
	let profileAnswer = $derived<Record<string, unknown> | null | undefined>(
		profileSave.answer === undefined ? form : profileSave.answer
	);
	let errors = $derived<SettingsErrors>(
		(answer && 'errors' in answer && (answer.errors as SettingsErrors)) || {}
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

	/**
	 * The value the user typed if a post without JavaScript failed, otherwise the
	 * stored value. Autosave answers are left out on purpose: the fields already
	 * hold what was typed, and an answer arriving late would overwrite an edit
	 * made since.
	 */
	function value(name: string, stored: string | number | null): string {
		const typed = form && 'values' in form ? form.values?.[name] : undefined;
		return typed ?? (stored === null ? '' : String(stored));
	}

	const labels: Record<Field, () => string> = {
		rent_min: () => m.settings_rent_min(),
		rent_max: () => m.settings_rent_max(),
		over_budget_pct: () => m.settings_over_budget(),
		include_utilities: () => m.settings_include_utilities(),
		radius_km: () => radiusLabel,
		rooms_min: () => m.settings_rooms_min(),
		rooms_max: () => m.settings_rooms_max(),
		target_move_in: () => m.settings_move_in(),
		alert_threshold: () => m.settings_threshold(),
		quiet_hours_start: () => m.settings_quiet_start(),
		quiet_hours_end: () => m.settings_quiet_end()
	};

	function errorText(field: Field, problem: SettingsProblem): string {
		switch (field) {
			case 'rent_min':
				return m.settings_error_rent();
			case 'rent_max':
				return problem === 'below_min' ? m.settings_error_rent_below() : m.settings_error_rent();
			case 'over_budget_pct':
				return m.settings_error_pct();
			case 'radius_km':
				return m.settings_error_radius();
			case 'rooms_min':
				return m.settings_error_rooms();
			case 'rooms_max':
				return problem === 'below_min' ? m.settings_error_rooms_below() : m.settings_error_rooms();
			case 'target_move_in':
				return m.settings_error_date();
			case 'alert_threshold':
				return m.settings_error_threshold();
			default:
				return m.settings_error_time();
		}
	}

	// Fields in page order, so the error list and focus follow the page.
	const ORDER: Field[] = [
		'rent_min',
		'rent_max',
		'over_budget_pct',
		'rooms_min',
		'rooms_max',
		'radius_km',
		'target_move_in',
		'alert_threshold',
		'quiet_hours_start',
		'quiet_hours_end'
	];
	let invalidFields = $derived(ORDER.filter((field) => errors[field]));

	// --- What the form holds right now, for the ticket readback ---

	let sheet: HTMLFormElement | undefined = $state();
	let current = $state<Record<string, string>>({});

	function read() {
		if (!sheet) return;
		const values = new FormData(sheet);
		current = Object.fromEntries(
			[...values].filter((entry): entry is [string, string] => typeof entry[1] === 'string')
		);
	}

	onMount(read);

	// Leaving with a field the server refused would lose it: ask first.
	beforeNavigate((navigation) => {
		if (save.status !== 'invalid' && save.status !== 'failed') return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.type === 'leave') return navigation.cancel();
		if (!confirm(m.settings_leave_confirm())) navigation.cancel();
	});
	// The profile form reloads the page; drop the flag so a refresh doesn't repeat it.
	let profileSaved = $state(false);
	afterNavigate(() => {
		if (page.url.searchParams.has('profile_saved')) {
			profileSaved = true;
			void replaceState(resolve('/(app)/settings'), page.state);
		}
	});

	// --- Readback figures (spec 6: the price cutoff is rent_max plus the allowance) ---

	function whole(raw: string | undefined): number | null {
		const cleaned = (raw ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
		if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
		return Number(cleaned);
	}

	function range(min: number | null, max: number | null): string {
		if (min === null || max === null) return '–';
		return min === max ? formatNumber(min) : `${formatNumber(min)}–${formatNumber(max)}`;
	}

	function clock(raw: string | undefined): string {
		if (!raw || !/^\d{2}:\d{2}/.test(raw)) return '–';
		return raw.endsWith(':00') ? raw.slice(0, 2) : raw.slice(0, 5);
	}

	let read_ = $derived({
		rentMin: whole(current.rent_min ?? value('rent_min', prefs.rent_min)),
		rentMax: whole(current.rent_max ?? value('rent_max', prefs.rent_max)),
		pct: whole(current.over_budget_pct ?? value('over_budget_pct', prefs.over_budget_pct)),
		roomsMin: whole(current.rooms_min ?? value('rooms_min', prefs.rooms_min)),
		roomsMax: whole(current.rooms_max ?? value('rooms_max', prefs.rooms_max)),
		km: whole(current.radius_km ?? value('radius_km', prefs.radius_km)),
		moveIn: current.target_move_in ?? value('target_move_in', prefs.target_move_in),
		threshold: whole(current.alert_threshold ?? value('alert_threshold', prefs.alert_threshold)),
		quietStart:
			current.quiet_hours_start ?? value('quiet_hours_start', prefs.quiet_hours_start.slice(0, 5)),
		quietEnd: current.quiet_hours_end ?? value('quiet_hours_end', prefs.quiet_hours_end.slice(0, 5))
	});

	let cap = $derived(
		read_.rentMax !== null && read_.pct !== null
			? rentCutoff({ rent_max: read_.rentMax, over_budget_pct: read_.pct })
			: null
	);

	// The slip comes into view while a save runs, just after, and while something needs fixing.
	let saveInView = $derived(
		save.status === 'saving' || save.status === 'invalid' || save.status === 'failed' || save.fresh
	);

	let showPasswords = $state(false);
</script>

<svelte:head>
	<title>{m.settings_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet field(
	name: Field,
	stored: string | number | null,
	options: { unit?: string; inputmode?: 'numeric' | 'decimal'; type?: 'text' | 'date' | 'time' }
)}
	{@const problem = errors[name]}
	<div class="field">
		<label for="f-{name}">
			{labels[name]()}{#if options.unit}<span class="visually-hidden"> ({options.unit})</span>{/if}
		</label>
		<span class="unit-input">
			<input
				id="f-{name}"
				{name}
				type={options.type ?? 'text'}
				inputmode={options.inputmode}
				autocomplete="off"
				class="figure"
				class:has-unit={options.unit}
				defaultValue={value(name, stored)}
				aria-invalid={problem ? true : undefined}
				aria-describedby={problem ? `e-${name}` : undefined}
				form={FORM_ID}
			/>
			{#if options.unit}<span class="unit" aria-hidden="true">{options.unit}</span>{/if}
		</span>
		{#if problem}<p class="field-error" id="e-{name}">{errorText(name, problem)}</p>{/if}
	</div>
{/snippet}

<h1>{m.settings_title()}</h1>

<!-- The ticket: a readback of the search and alerts below, updated as you type. -->
<section class="coupon ticket" aria-labelledby="ticket-title">
	<div class="stub">
		<span class="stub-label">{m.settings_ticket_stub()}</span>
		<a
			class="stub-score"
			href="#f-alert_threshold"
			aria-label={m.settings_edit({ field: m.settings_threshold() })}
		>
			{read_.threshold ?? '–'}
		</a>
	</div>
	<div class="coupon-body">
		<h2 id="ticket-title" class="ticket-title">{m.settings_ticket_title()}</h2>
		<p class="coupon-meta">
			{areaNames ? m.settings_ticket_meta({ area: areaNames }) : m.settings_ticket_meta_personal()}
		</p>
		<div class="ticket-facts">
			<a href="#f-rent_min">
				<span class="box-label">{m.settings_fact_rent()}</span>
				<span class="fact-value">{range(read_.rentMin, read_.rentMax)}</span>
			</a>
			<a href="#f-over_budget_pct">
				<span class="box-label">{m.settings_fact_cap()}</span>
				<span class="fact-value">{cap === null ? '–' : formatNumber(Math.round(cap))}</span>
			</a>
			<a href="#f-rooms_min">
				<span class="box-label">{m.settings_fact_rooms()}</span>
				<span class="fact-value">{range(read_.roomsMin, read_.roomsMax)}</span>
			</a>
			<a href="#f-radius_km">
				<span class="box-label">{m.settings_fact_distance()}</span>
				<span class="fact-value">{read_.km === null ? '–' : `${formatNumber(read_.km)} km`}</span>
			</a>
			<a href="#f-target_move_in">
				<span class="box-label">{m.settings_fact_move_in()}</span>
				{#if /^\d{4}-\d{2}-\d{2}$/.test(read_.moveIn)}
					<span class="fact-value">{formatDate(read_.moveIn)}</span>
				{:else}
					<span class="badge muted">{m.settings_move_in_any()}</span>
				{/if}
			</a>
			<a href="#f-quiet_hours_start">
				<span class="box-label">{m.settings_fact_quiet()}</span>
				<span class="fact-value">{clock(read_.quietStart)}–{clock(read_.quietEnd)}</span>
			</a>
		</div>
	</div>
</section>

<!--
	One form for search and alerts. The form wraps the cards, and fields outside
	the <form> join it with form="settings-form".
-->
<div class="settings-sheet" oninput={read} onchange={read} {@attach save.watch}>
	<form
		id={FORM_ID}
		method="POST"
		action="?/save"
		novalidate
		bind:this={sheet}
		use:enhance={save.submit}
		{@attach save.form}
	></form>

	<section class="card" aria-labelledby="search-title">
		<h2 id="search-title">{m.settings_search()}</h2>

		<div class="pair">
			{@render field('rent_min', prefs.rent_min, {
				unit: m.unit_sek_month(),
				inputmode: 'numeric'
			})}
			{@render field('rent_max', prefs.rent_max, {
				unit: m.unit_sek_month(),
				inputmode: 'numeric'
			})}
		</div>
		<div class="pair">
			{@render field('over_budget_pct', prefs.over_budget_pct, {
				unit: m.unit_percent(),
				inputmode: 'numeric'
			})}
		</div>
		{#if cap !== null}
			<p class="readback">
				{m.settings_over_budget_readback({ rent: formatRent(cap) })}
			</p>
		{/if}
		<label class="checkbox">
			<input
				type="checkbox"
				name="include_utilities"
				form={FORM_ID}
				defaultChecked={form && 'values' in form && form.values
					? form.values.include_utilities === 'on'
					: prefs.include_utilities}
			/>
			{m.settings_include_utilities()}
		</label>

		<hr class="perforation" />

		<div class="pair">
			{@render field('rooms_min', prefs.rooms_min, { inputmode: 'numeric' })}
			{@render field('rooms_max', prefs.rooms_max, { inputmode: 'numeric' })}
		</div>
		{@render field('radius_km', prefs.radius_km, { unit: m.unit_km(), inputmode: 'decimal' })}
		{@render field('target_move_in', prefs.target_move_in, { type: 'date' })}

		<p class="muted small">{m.settings_hidden_note()}</p>
	</section>

	<section class="card" id="alerts" aria-labelledby="alerts-title">
		<h2 id="alerts-title">{m.settings_alerts()}</h2>

		<p class="muted small">
			{m.settings_alerts_device()}
			<a href="#device">{m.settings_alerts_device_link()}</a>
		</p>

		<div class="field">
			<label for="f-alert_threshold">{m.settings_threshold()}</label>
			<span class="slider-row">
				<input
					id="f-alert_threshold"
					type="range"
					name="alert_threshold"
					min="0"
					max="100"
					defaultValue={value('alert_threshold', prefs.alert_threshold)}
					aria-invalid={errors.alert_threshold ? true : undefined}
					aria-describedby="threshold-hint{errors.alert_threshold ? ' e-alert_threshold' : ''}"
					form={FORM_ID}
				/>
				<output for="f-alert_threshold" class="threshold-output">{read_.threshold ?? '–'}</output>
			</span>
			<p class="muted small" id="threshold-hint">
				{m.settings_threshold_hint({ score: read_.threshold ?? '–' })}
				<span class="stamp good">{m.listing_strong_match()}</span>
			</p>
			{#if errors.alert_threshold}<p class="field-error" id="e-alert_threshold">
					{errorText('alert_threshold', errors.alert_threshold)}
				</p>{/if}
		</div>

		<div class="pair">
			{@render field('quiet_hours_start', prefs.quiet_hours_start.slice(0, 5), { type: 'time' })}
			{@render field('quiet_hours_end', prefs.quiet_hours_end.slice(0, 5), { type: 'time' })}
		</div>
		<p class="muted small">{m.settings_quiet_note()}</p>
	</section>

	<!-- Saving needs no button: the slip comes into view while a save runs or needs a fix. -->
	<div class="save-bar" class:floating={saveInView}>
		{#if invalidFields.length}
			<div class="warning save-errors" role="alert">
				<p>{m.settings_invalid()}</p>
				<ul>
					{#each invalidFields as name (name)}
						<li><a href="#f-{name}">{labels[name]()}</a></li>
					{/each}
				</ul>
			</div>
		{:else}
			<SaveState {save} />
		{/if}
		<noscript>
			<button type="submit" form={FORM_ID}>{m.settings_save()}</button>
		</noscript>
	</div>
</div>

<!-- This phone or computer: install and notifications. Acts at once, outside the form. -->
<section class="card" id="device" aria-labelledby="device-title">
	<h2 id="device-title">{m.device_title()}</h2>
	<DeviceSetup vapidPublicKey={data.vapidPublicKey} />
</section>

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
