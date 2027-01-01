<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import { kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import DeviceState from '#lib/push/DeviceState.svelte';
	import { saveOnLeaving } from '#lib/autosave/leaving.ts';
	import { FOLLOW_UP_DAY_OPTIONS } from '#lib/follow-up.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { slipSize } from '#lib/autosave/slip-size.ts';
	import {
		DIGEST_MODES,
		REMINDER_DAY_OPTIONS,
		REMINDER_HOUR_OPTIONS,
		STATUS_CHANGES_MODES,
		parseAlertForm,
		type AlertInput,
		type SettingsErrors
	} from '#lib/preferences.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const FORM_ID = 'alerts-form';
	type Field = keyof AlertInput;

	let prefs = $derived(data.preferences);
	// Alerts save as each field is set or left.
	const save = new Autosave({ refresh: false });

	const resume = kept({
		after: () => void refocus(() => document.getElementById('alerts-resumed'))
	});

	/** The latest answer: from this visit's saves, or from a form post without JavaScript. */
	let answer = $derived<Record<string, unknown> | null | undefined>(
		save.answer === undefined ? form : save.answer
	);
	let errors = $derived<SettingsErrors>(
		(answer && 'errors' in answer && (answer.errors as SettingsErrors)) || {}
	);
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
		alert_threshold: () => (alertsPerHome ? m.settings_threshold() : m.settings_threshold_stamp()),
		quiet_hours_start: () => m.settings_quiet_start(),
		quiet_hours_end: () => m.settings_quiet_end(),
		reminder_hours_before: () => m.settings_reminder_hours(),
		reminder_saved_days: () => m.settings_reminder_saved_days(),
		reminder_follow_up_days: () => m.settings_follow_up_days(),
		digest_mode: () => m.settings_digest_mode(),
		digest_time: () => m.settings_digest_time(),
		notify_status_changes: () => m.settings_status_changes(),
		notify_notes: () => m.settings_notes()
	};

	const digestModeLabels: Record<(typeof DIGEST_MODES)[number], () => string> = {
		off: () => m.settings_digest_off(),
		only: () => m.settings_digest_only(),
		with_alerts: () => m.settings_digest_with_alerts()
	};

	const statusChangesLabels: Record<(typeof STATUS_CHANGES_MODES)[number], () => string> = {
		all: () => m.settings_status_changes_all(),
		important: () => m.settings_status_changes_important(),
		off: () => m.settings_status_changes_off()
	};

	function errorText(field: Field): string {
		switch (field) {
			case 'alert_threshold':
				return m.settings_error_threshold();
			case 'reminder_hours_before':
			case 'reminder_saved_days':
			case 'reminder_follow_up_days':
				return m.settings_error_reminder();
			case 'digest_mode':
			case 'notify_status_changes':
			case 'notify_notes':
				return m.settings_error_digest_mode();
			default:
				return m.settings_error_time();
		}
	}

	// Fields in page order, so the error list and focus follow the page.
	const ORDER: Field[] = [
		'digest_mode',
		'digest_time',
		'alert_threshold',
		'quiet_hours_start',
		'quiet_hours_end',
		'reminder_hours_before',
		'reminder_saved_days',
		'reminder_follow_up_days',
		'notify_status_changes',
		'notify_notes'
	];
	let invalidFields = $derived(ORDER.filter((field) => errors[field]));

	// --- What the form holds right now, for the threshold readout and the digest time ---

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

	saveOnLeaving(save, (fields) => !parseAlertForm(fields).ok);

	// --- Readback figures (spec 6: the price cutoff is rent_max plus the allowance) ---

	function whole(raw: string | undefined): number | null {
		const cleaned = (raw ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
		if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
		return Number(cleaned);
	}

	let read_ = $derived({
		threshold: whole(current.alert_threshold ?? value('alert_threshold', prefs.alert_threshold)),
		digestMode: current.digest_mode ?? value('digest_mode', prefs.digest_mode),
		digestTime: current.digest_time ?? value('digest_time', prefs.digest_time.slice(0, 5))
	});

	/** Digests go out with the hourly run, so the choice is a whole hour, and an older time as it was. */
	let digestTimes = $derived(
		[
			...new Set([
				...Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`),
				prefs.digest_time.slice(0, 5)
			])
		].sort()
	);

	// The same time twice means no quiet hours (spec 7.4): the box is then unticked,
	// and the fields behind it hold the usual hours for when it is ticked.
	let storedQuiet = $derived(prefs.quiet_hours_start !== prefs.quiet_hours_end);
	let quietOn = $derived(
		'quiet_hours_start' in current ? current.quiet_hours === 'on' : storedQuiet
	);
	let quietSame = $derived(
		quietOn && !!current.quiet_hours_start && current.quiet_hours_start === current.quiet_hours_end
	);

	// The threshold gives no notification with the digest only, or with alerts turned off.
	let alertsPerHome = $derived(!prefs.alerts_paused && read_.digestMode !== 'only');
	let thresholdHint = $derived(
		prefs.alerts_paused
			? m.settings_threshold_hint_paused
			: alertsPerHome
				? m.settings_threshold_hint
				: m.settings_threshold_hint_digest
	);

	// The slip comes into view while a save runs, just after, and while something needs fixing.
	let saveInView = $derived(
		save.status === 'saving' || save.status === 'invalid' || save.status === 'failed' || save.fresh
	);
</script>

<svelte:head>
	<title>{m.settings_nav_alerts()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

{#snippet field(
	name: Field,
	stored: string | number | null,
	options: {
		unit?: string;
		inputmode?: 'numeric' | 'decimal';
		type?: 'text' | 'date' | 'time';
		hint?: string;
	}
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
				aria-describedby={[problem && `e-${name}`, options.hint].filter(Boolean).join(' ') ||
					undefined}
				form={FORM_ID}
			/>
			{#if options.unit}<span class="unit" aria-hidden="true">{options.unit}</span>{/if}
		</span>
		{#if problem}<p class="field-error" id="e-{name}">{errorText(name)}</p>{/if}
	</div>
{/snippet}

<h1>{m.settings_alerts_title()}</h1>

{#if form && 'resumed' in form && !prefs.alerts_paused}
	<p class="success" role="status" id="alerts-resumed" tabindex="-1">
		{m.settings_alerts_resumed()}
	</p>
{/if}

<!--
	One form for the alerts. The form wraps the card, and fields outside the
	<form> join it with form="alerts-form".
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

	<section class="card" id="alerts" aria-label={m.settings_nav_alerts()}>
		<DeviceState />

		<!-- The same look as SaveState's line; the slip at the bottom says how each save went. -->
		<p class="save-status">{m.autosave_idle()}</p>

		<!-- New listings (spec 7.4): first how to hear of them, then the threshold the choice depends on. -->
		<h2 id="new-homes">{m.settings_new_homes()}</h2>
		{#if prefs.alerts_paused}
			<!-- Turned off by the member once the search was over (spec 7.19): the choices would do nothing. -->
			<div class="warning paused">
				<p>{m.settings_alerts_paused()}</p>
				<form method="POST" action="?/resume" use:enhance={resume}>
					<button type="submit">{m.settings_alerts_resume()}</button>
				</form>
				{#if form && 'resumeFailed' in form}
					<p class="error" role="alert">{m.error_generic()}</p>
				{/if}
			</div>
			<input type="hidden" name="digest_mode" value={prefs.digest_mode} form={FORM_ID} />
		{:else}
			<fieldset
				class="field reminder-hours"
				aria-describedby={errors.digest_mode ? 'e-digest_mode' : undefined}
			>
				<legend id="f-digest_mode">{m.settings_digest_mode()}</legend>
				<div class="digest-modes">
					{#each DIGEST_MODES as mode (mode)}
						<label class="checkbox">
							<input
								type="radio"
								name="digest_mode"
								value={mode}
								form={FORM_ID}
								defaultChecked={value('digest_mode', prefs.digest_mode) === mode}
							/>
							{digestModeLabels[mode]()}
						</label>
					{/each}
				</div>
				{#if errors.digest_mode}<p class="field-error" id="e-digest_mode">
						{errorText('digest_mode')}
					</p>{/if}
			</fieldset>
		{/if}

		<div class="field">
			<label for="f-alert_threshold">{labels.alert_threshold()}</label>
			<span class="slider-row">
				<!-- Steps of five are easy to hit with a thumb; a value between them, set before, stays. -->
				<input
					id="f-alert_threshold"
					type="range"
					name="alert_threshold"
					min="0"
					max="100"
					step={prefs.alert_threshold % 5 === 0 ? 5 : 1}
					defaultValue={value('alert_threshold', prefs.alert_threshold)}
					aria-valuetext={m.settings_threshold_value({ score: read_.threshold ?? '–' })}
					aria-invalid={errors.alert_threshold ? true : undefined}
					aria-describedby="threshold-hint{errors.alert_threshold ? ' e-alert_threshold' : ''}"
					form={FORM_ID}
				/>
				<output for="f-alert_threshold" class="threshold-output">
					{read_.threshold ?? '–'}<span class="of">{m.settings_threshold_of()}</span>
				</output>
			</span>
			<p class="muted small" id="threshold-hint">
				{thresholdHint({ score: read_.threshold ?? '–' })}
				<span class="stamp good">{m.listing_strong_match()}</span>
			</p>
			{#if errors.alert_threshold}<p class="field-error" id="e-alert_threshold">
					{errorText('alert_threshold')}
				</p>{/if}
		</div>

		{#if read_.digestMode !== 'off' && !prefs.alerts_paused}
			<div class="field">
				<label for="f-digest_time">{m.settings_digest_time()}</label>
				<select
					id="f-digest_time"
					name="digest_time"
					class="figure"
					form={FORM_ID}
					aria-invalid={errors.digest_time ? true : undefined}
					aria-describedby="digest-hint{errors.digest_time ? ' e-digest_time' : ''}"
				>
					{#each digestTimes as time (time)}
						<option value={time} selected={read_.digestTime === time}>{time}</option>
					{/each}
				</select>
				<p class="muted small" id="digest-hint">{m.settings_digest_hint()}</p>
				{#if errors.digest_time}<p class="field-error" id="e-digest_time">
						{errorText('digest_time')}
					</p>{/if}
			</div>
		{:else}
			<input type="hidden" name="digest_time" value={read_.digestTime} form={FORM_ID} />
		{/if}

		<hr class="perforation" />

		<h2 id="quiet">{m.settings_quiet()}</h2>
		<div class="field">
			<input type="hidden" name="quiet_hours" value="off" form={FORM_ID} />
			<label class="checkbox">
				<input
					type="checkbox"
					name="quiet_hours"
					value="on"
					form={FORM_ID}
					defaultChecked={storedQuiet}
				/>
				{m.settings_quiet_on()}
			</label>
			<!-- Kept in the form while hidden, so ticking the box saves their times. -->
			<div class="pair" hidden={!quietOn}>
				{@render field(
					'quiet_hours_start',
					storedQuiet ? prefs.quiet_hours_start.slice(0, 5) : '22:00',
					{ type: 'time', hint: 'quiet-hint' }
				)}
				{@render field(
					'quiet_hours_end',
					storedQuiet ? prefs.quiet_hours_end.slice(0, 5) : '07:00',
					{ type: 'time', hint: 'quiet-hint' }
				)}
			</div>
			<p class="muted small" id="quiet-hint">
				{!quietOn
					? m.settings_quiet_off_note()
					: quietSame
						? m.settings_quiet_same()
						: m.settings_quiet_note()}
			</p>
		</div>

		<hr class="perforation" />

		<!-- Reminders for saved listings and viewings (spec 7.7). -->
		<h2 id="reminders">{m.settings_reminders()}</h2>
		<fieldset
			class="field reminder-hours"
			aria-describedby="reminder-hours-hint{errors.reminder_hours_before
				? ' e-reminder_hours_before'
				: ''}"
		>
			<legend id="f-reminder_hours_before">{m.settings_reminder_hours()}</legend>
			<div class="chips">
				{#each REMINDER_HOUR_OPTIONS as hours (hours)}
					<label class="checkbox">
						<input
							type="checkbox"
							name="reminder_hours_before"
							value={hours}
							form={FORM_ID}
							defaultChecked={prefs.reminder_hours_before.includes(hours)}
						/>
						{m.settings_reminder_hours_option({ hours })}
					</label>
				{/each}
			</div>
			<p class="muted small" id="reminder-hours-hint">{m.settings_reminder_hours_hint()}</p>
			{#if errors.reminder_hours_before}<p class="field-error" id="e-reminder_hours_before">
					{errorText('reminder_hours_before')}
				</p>{/if}
		</fieldset>

		<div class="field">
			<label for="f-reminder_saved_days">{m.settings_reminder_saved_days()}</label>
			<select
				id="f-reminder_saved_days"
				name="reminder_saved_days"
				form={FORM_ID}
				aria-invalid={errors.reminder_saved_days ? true : undefined}
				aria-describedby="reminder-saved-hint"
			>
				{#each REMINDER_DAY_OPTIONS as days (days)}
					<option
						value={days}
						selected={Number(value('reminder_saved_days', prefs.reminder_saved_days)) === days}
					>
						{days === 0
							? m.settings_reminder_saved_off()
							: days === 1
								? m.settings_reminder_saved_option_one()
								: m.settings_reminder_saved_option({ days })}
					</option>
				{/each}
			</select>
			<p class="muted small" id="reminder-saved-hint">{m.settings_reminder_saved_hint()}</p>
		</div>

		<div class="field">
			<label for="f-reminder_follow_up_days">{m.settings_follow_up_days()}</label>
			<select
				id="f-reminder_follow_up_days"
				name="reminder_follow_up_days"
				form={FORM_ID}
				aria-invalid={errors.reminder_follow_up_days ? true : undefined}
				aria-describedby="follow-up-hint"
			>
				{#each FOLLOW_UP_DAY_OPTIONS as days (days)}
					<option
						value={days}
						selected={Number(value('reminder_follow_up_days', prefs.reminder_follow_up_days)) ===
							days}
					>
						{days === 0
							? m.settings_reminder_saved_off()
							: m.settings_reminder_saved_option({ days })}
					</option>
				{/each}
			</select>
			<p class="muted small" id="follow-up-hint">{m.settings_follow_up_hint()}</p>
		</div>

		<hr class="perforation" />

		<!-- What the other member does (spec 7.4). -->
		<h2 id="together">{m.settings_together()}</h2>
		{#if data.alone}
			<p class="muted small">
				{m.settings_together_alone()}
				<a href={resolve('/(app)/settings/household')}>{m.settings_together_invite()}</a>
			</p>
			<input
				type="hidden"
				name="notify_status_changes"
				value={prefs.notify_status_changes}
				form={FORM_ID}
			/>
			<input
				type="hidden"
				name="notify_notes"
				value={prefs.notify_notes ? 'on' : 'off'}
				form={FORM_ID}
			/>
		{:else}
			<!-- About both of the settings below. -->
			<p class="muted small" id="status-changes-hint">{m.settings_status_changes_hint()}</p>
			<fieldset class="field reminder-hours" aria-describedby="status-changes-hint">
				<legend id="f-notify_status_changes">{m.settings_status_changes()}</legend>
				<div class="digest-modes">
					{#each STATUS_CHANGES_MODES as mode (mode)}
						<label class="checkbox">
							<input
								type="radio"
								name="notify_status_changes"
								value={mode}
								form={FORM_ID}
								defaultChecked={value('notify_status_changes', prefs.notify_status_changes) ===
									mode}
							/>
							{statusChangesLabels[mode]()}
						</label>
					{/each}
				</div>
				{#if errors.notify_status_changes}<p class="field-error" id="e-notify_status_changes">
						{errorText('notify_status_changes')}
					</p>{/if}
			</fieldset>
			<div class="field">
				<input type="hidden" name="notify_notes" value="off" form={FORM_ID} />
				<label class="checkbox" id="f-notify_notes">
					<input
						type="checkbox"
						name="notify_notes"
						value="on"
						form={FORM_ID}
						defaultChecked={form && 'values' in form && form.values?.notify_notes !== undefined
							? form.values.notify_notes === 'on'
							: prefs.notify_notes}
						aria-describedby="notes-hint status-changes-hint"
					/>
					{m.settings_notes()}
				</label>
				<p class="muted small" id="notes-hint">{m.settings_notes_hint()}</p>
				{#if errors.notify_notes}<p class="field-error" id="e-notify_notes">
						{errorText('notify_notes')}
					</p>{/if}
			</div>
		{/if}

		<hr class="perforation" />

		<!-- What has no setting here, so nothing that arrives is a surprise. -->
		<h2 id="also">{m.settings_also()}</h2>
		<ul class="also">
			<li>{m.settings_also_changes()}</li>
			<li>
				{m.settings_also_queues()}
				<a href={resolve('/(app)/search/queues')}>{m.settings_also_queues_link()}</a>
			</li>
			<li>{m.settings_also_move()}</li>
			<li>
				{m.settings_also_landlords()}
				<a href={resolve('/(app)/search/areas')}>{m.settings_also_landlords_link()}</a>
			</li>
			<li>
				{m.settings_also_household()}
				<a href={resolve('/(app)/settings/household')}>{m.settings_also_household_link()}</a>
			</li>
		</ul>
	</section>

	<!-- Saving needs no button: the slip comes into view while a save runs or needs a fix. -->
	<div
		class="save-bar"
		class:floating={saveInView}
		class:resting={save.status === 'idle'}
		{@attach slipSize}
	>
		{#if invalidFields.length}
			<div class="save-errors" role="alert">
				<p>{m.settings_invalid_rest()}</p>
				<ul>
					{#each invalidFields as name (name)}
						<li><a href="#f-{name}">{labels[name]()}</a></li>
					{/each}
				</ul>
			</div>
		{:else}
			<SaveState {save} idle="" />
		{/if}
	</div>
	<noscript>
		<button type="submit" form={FORM_ID}>{m.settings_save()}</button>
	</noscript>
</div>
