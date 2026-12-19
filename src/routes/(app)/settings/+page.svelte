<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let prefs = $derived(data.preferences);
	let errors = $derived<Record<string, boolean | undefined>>(form?.errors ?? {});

	/** The value the user typed if saving failed, otherwise the stored value. */
	function value(name: string, stored: string | number | null): string {
		const typed = form?.values?.[name];
		return typed ?? (stored === null ? '' : String(stored));
	}
</script>

<svelte:head>
	<title>{m.settings_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.settings_title()}</h1>
<p class="muted">{m.settings_personal_note()}</p>

{#if data.saved && !form}<p role="status" class="success">{m.settings_saved()}</p>{/if}
{#if form?.saveFailed}<p class="error" role="alert">{m.error_generic()}</p>{/if}
{#if form && !form.saveFailed}<p class="error" role="alert">{m.settings_invalid()}</p>{/if}

<!-- A plain form post (no enhance): saving reloads the page so a language change applies everywhere. -->
<form method="POST" class="settings">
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
				checked={form?.values ? form.values.include_utilities === 'on' : prefs.include_utilities}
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
	</fieldset>

	<button type="submit">{m.settings_save()}</button>
</form>
