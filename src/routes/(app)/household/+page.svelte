<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatCoordinates, type SearchArea } from '#lib/area.ts';
	import { LANDLORDS } from '#lib/landlords.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const formatDate = (iso: string) =>
		new Date(iso).toLocaleDateString(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');

	function sourcesOf(area: SearchArea): string {
		const names = [
			...(area.qasaArea ? [`${sourceLabel.qasa()} (${area.qasaArea})`] : []),
			...area.landlords.map((name) =>
				name in sourceLabel ? sourceLabel[name as keyof typeof sourceLabel]() : name
			)
		];
		return names.length > 0 ? m.area_sources({ sources: names.join(', ') }) : m.area_sources_none();
	}

	/** The submitted values when this form came back with errors, else the saved area. */
	function areaFields(area: SearchArea | null) {
		const key = area?.id ?? 'new';
		if (form && 'areaValues' in form && form.areaValues && form.area === key) {
			const v = form.areaValues;
			return {
				name: String(v.name ?? ''),
				center: String(v.center ?? ''),
				qasa: v.qasa === 'on',
				qasaArea: String(v.qasa_area ?? ''),
				landlords: Array.isArray(v.landlords) ? v.landlords : []
			};
		}
		return {
			name: area?.name ?? '',
			center: area ? formatCoordinates(area.center) : '',
			qasa: area ? area.qasaArea !== null : true,
			qasaArea: area?.qasaArea ?? '',
			landlords: area?.landlords ?? []
		};
	}

	function areaErrors(area: SearchArea | null) {
		const key = area?.id ?? 'new';
		return form && 'areaErrors' in form && form.areaErrors && form.area === key
			? form.areaErrors
			: {};
	}
</script>

{#snippet areaForm(area: SearchArea | null)}
	{@const fields = areaFields(area)}
	{@const errors = areaErrors(area)}
	{@const key = area?.id ?? 'new'}
	<form method="POST" action={area ? '?/saveArea' : '?/addArea'} use:enhance>
		{#if area}<input type="hidden" name="id" value={area.id} />{/if}
		<label>
			{m.area_name_label()}
			<input name="name" value={fields.name} maxlength="100" required aria-invalid={errors.name} />
		</label>
		{#if errors.name}<p class="error" role="alert">{m.area_error_name()}</p>{/if}
		<label>
			{m.area_center_label()}
			<input
				name="center"
				value={fields.center}
				inputmode="decimal"
				placeholder="55.5565, 14.3532"
				required
				aria-invalid={errors.center}
				aria-describedby="center-hint-{key}"
			/>
		</label>
		<p class="muted small" id="center-hint-{key}">{m.area_center_hint()}</p>
		{#if errors.center}<p class="error" role="alert">{m.area_error_center()}</p>{/if}
		<label class="checkbox">
			<input type="checkbox" name="qasa" checked={fields.qasa} />
			{m.area_qasa_label()}
		</label>
		<label>
			{m.area_qasa_area_label()}
			<input
				name="qasa_area"
				value={fields.qasaArea}
				maxlength="103"
				placeholder="se/…"
				autocapitalize="off"
				spellcheck="false"
				aria-invalid={errors.qasa_area}
				aria-describedby="qasa-hint-{key}"
			/>
		</label>
		<p class="muted small" id="qasa-hint-{key}">{m.area_qasa_area_hint()}</p>
		{#if errors.qasa_area}<p class="error" role="alert">{m.area_error_qasa_area()}</p>{/if}
		<fieldset>
			<legend>{m.area_landlords_label()}</legend>
			{#each LANDLORDS as landlord (landlord.name)}
				<label class="checkbox">
					<input
						type="checkbox"
						name="landlords"
						value={landlord.name}
						checked={fields.landlords.includes(landlord.name)}
					/>
					{m.area_landlord_option({
						landlord: sourceLabel[landlord.name](),
						municipality: landlord.municipality
					})}
				</label>
			{/each}
			<p class="muted small">{m.area_landlords_missing()}</p>
		</fieldset>
		{#if form && 'areaError' in form && form.areaError && form.area === key}
			<p class="error" role="alert">{form.areaError}</p>
		{/if}
		<button type="submit">{area ? m.area_save() : m.area_add()}</button>
		{#if form && 'areaSaved' in form && form.areaSaved && form.area === key}
			<p role="status" class="success">{m.area_saved()}</p>
		{/if}
	</form>
{/snippet}

<svelte:head>
	<title>{m.household_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.household_title()}</h1>

<section class="card">
	<form method="POST" action="?/rename" use:enhance class="inline">
		<label>
			{m.household_name_label()}
			<input name="name" value={data.household.name} maxlength="100" required />
		</label>
		<button type="submit">{m.household_rename()}</button>
	</form>
	{#if form?.renamed}<p role="status">{m.household_renamed()}</p>{/if}
	{#if form?.renameError}<p class="error" role="alert">{form.renameError}</p>{/if}
</section>

<section class="card">
	<h2>{m.areas_title()}</h2>
	<p>{m.areas_intro()}</p>
	{#if data.areas.length === 0}<p class="muted">{m.areas_none()}</p>{/if}
	{#each data.areas as area (area.id)}
		<details class="area" open={(form && 'area' in form && form.area === area.id) || undefined}>
			<summary>
				<strong>{area.name}</strong>
				<span class="muted small">· {sourcesOf(area)}</span>
			</summary>
			{@render areaForm(area)}
			<form method="POST" action="?/removeArea" use:enhance class="inline">
				<input type="hidden" name="id" value={area.id} />
				<button type="submit" class="link">{m.area_remove()}</button>
			</form>
		</details>
	{/each}
	{#if form && 'areaRemoved' in form && form.areaRemoved}
		<p role="status">{m.area_removed()}</p>
	{/if}

	{#if data.areas.length < data.maxAreas}
		<details
			class="area"
			open={data.areas.length === 0 || (form && 'area' in form && form.area === 'new') || undefined}
		>
			<summary>{m.area_add_title()}</summary>
			{@render areaForm(null)}
		</details>
	{:else}
		<p class="muted">{m.error_too_many_areas()}</p>
	{/if}
</section>

<section class="card">
	<h2>{m.household_members()}</h2>
	<ul>
		{#each data.members as member (member.id)}
			<li>
				{member.display_name ?? member.email}
				{#if member.display_name}<span class="muted">({member.email})</span>{/if}
				{#if member.id === data.profile.id}<span class="muted">· {m.household_you()}</span>{/if}
			</li>
		{/each}
	</ul>

	{#if data.invitations.length > 0}
		<h3>{m.household_invitations()}</h3>
		<ul>
			{#each data.invitations as invitation (invitation.id)}
				<li>
					{invitation.email}
					<span class="muted">
						· {m.household_invited_on({ date: formatDate(invitation.created_at) })}
					</span>
					<form method="POST" action="?/cancel" use:enhance class="inline">
						<input type="hidden" name="id" value={invitation.id} />
						<button type="submit" class="link">{m.household_cancel_invitation()}</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
	{#if form && 'cancelError' in form}<p class="error" role="alert">{form.cancelError}</p>{/if}
</section>

<section class="card">
	<h2>{m.household_invite_title()}</h2>
	{#if data.canInvite}
		<p>{m.household_invite_intro()}</p>
		<form method="POST" action="?/invite" use:enhance>
			<label>
				{m.household_invite_email_label()}
				<input type="email" name="email" value={form?.email ?? ''} autocomplete="off" required />
			</label>
			{#if form?.inviteError}<p class="error" role="alert">{form.inviteError}</p>{/if}
			<button type="submit">{m.household_invite_send()}</button>
		</form>
	{:else}
		<p class="muted">{m.household_full()}</p>
	{/if}
	{#if form?.inviteSuccess}<p role="status">{form.inviteSuccess}</p>{/if}
</section>
