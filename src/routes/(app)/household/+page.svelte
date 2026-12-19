<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { formatCoordinates, type SearchArea } from '#lib/area.ts';
	import { LANDLORDS } from '#lib/landlords.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const formatDate = (iso: string) =>
		new Date(iso).toLocaleDateString(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');

	const seatsFilled = $derived(data.members.length);

	/** The form whose request is running: its button is disabled until the answer comes back. */
	let pending = $state<string | null>(null);
	/** Set when the name field changes after a save, so "saved" stops showing. */
	let nameEdited = $state(false);

	function submitting(key: string): SubmitFunction {
		return () => {
			pending = key;
			return async ({ update }) => {
				await update();
				pending = null;
				nameEdited = false;
			};
		};
	}

	const renameOpen = $derived(Boolean(form && 'renameError' in form && form.renameError));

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

<!-- Lets a long address wrap at the @ before it breaks anywhere else. -->
{#snippet email(address: string)}
	{@const at = address.lastIndexOf('@')}
	{#if at > 0}{address.slice(0, at)}<wbr />{address.slice(at)}{:else}{address}{/if}
{/snippet}

<svelte:head>
	<title>{m.household_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.household_title()}</h1>

<section class="manifest" aria-labelledby="household-name">
	<header class="manifest-head">
		<h2 id="household-name" class="manifest-title">{data.household.name}</h2>
		<p class="feed-count">{m.household_seats({ filled: seatsFilled, max: data.maxMembers })}</p>
		<details class="rename" open={renameOpen || undefined}>
			<summary>{m.household_rename()}</summary>
			<form method="POST" action="?/rename" use:enhance={submitting('rename')} class="inline">
				<label>
					{m.household_name_label()}
					<input
						name="name"
						value={data.household.name}
						maxlength="100"
						pattern=".*\S.*"
						required
						oninput={() => (nameEdited = true)}
						aria-invalid={form?.renameError ? true : undefined}
						aria-describedby={form?.renameError ? 'rename-error' : undefined}
					/>
				</label>
				<button type="submit" class="secondary" disabled={pending === 'rename'}>
					{pending === 'rename' ? m.household_saving() : m.household_rename_save()}
				</button>
			</form>
			{#if form?.renameError}
				<p class="error" role="alert" id="rename-error">{form.renameError}</p>
			{/if}
		</details>
		{#if form?.renamed && !nameEdited}
			<p role="status" class="success">{m.household_renamed()}</p>
		{/if}
	</header>

	<ol class="seats" aria-label={m.household_members()}>
		{#each data.members as member, i (member.id)}
			{@const isYou = member.id === data.profile.id}
			<li class="seat">
				<div class="seat-stub">
					<span class="box-label">{m.household_seat()}</span>
					<span class="seat-number">{i + 1}</span>
				</div>
				<div class="seat-body">
					<div class="seat-head">
						<p class="seat-name" class:email={!member.display_name}>
							{#if member.display_name}{member.display_name}{:else}{@render email(
									member.email
								)}{/if}
						</p>
						{#if isYou}<span class="stamp status">{m.household_you()}</span>{/if}
					</div>
					{#if member.display_name}
						<p class="seat-meta email">{@render email(member.email)}</p>
					{:else}
						<p class="seat-meta">
							<span class="badge muted">{m.household_no_name()}</span>
							{#if isYou}
								<a href={resolve('/(app)/settings')}>{m.household_add_name()}</a>
							{/if}
						</p>
					{/if}
				</div>
			</li>
		{/each}

		{#each data.invitations as invitation, i (invitation.id)}
			<li class="seat">
				<div class="seat-stub">
					<span class="box-label">{m.household_seat()}</span>
					<span class="seat-number">{data.members.length + i + 1}</span>
				</div>
				<div class="seat-body">
					<div class="seat-head">
						<p class="seat-name email">{@render email(invitation.email)}</p>
						<span class="stamp status">{m.household_waiting()}</span>
					</div>
					<p class="seat-meta">
						{m.household_invited()}
						<span class="carbon">{formatDate(invitation.created_at)}</span>
					</p>
					{#if form?.inviteSuccess}
						<p role="status" class="success">{form.inviteSuccess}</p>
					{/if}
					<p class="seat-note">{m.household_pending_note()}</p>
					<form
						method="POST"
						action="?/cancel"
						use:enhance={submitting(`cancel-${invitation.id}`)}
						class="inline"
					>
						<input type="hidden" name="id" value={invitation.id} />
						<button
							type="submit"
							class="link seat-action"
							aria-label={m.household_cancel_invitation_to({ email: invitation.email })}
							disabled={pending === `cancel-${invitation.id}`}
						>
							{pending === `cancel-${invitation.id}`
								? m.household_cancelling()
								: m.household_cancel_invitation()}
						</button>
					</form>
					{#if form && 'cancelError' in form && form.cancelId === invitation.id}
						<p class="error" role="alert">{form.cancelError}</p>
					{/if}
				</div>
			</li>
		{/each}

		{#if data.canInvite}
			<li class="seat open">
				<div class="seat-stub">
					<span class="box-label">{m.household_seat()}</span>
					<span class="seat-number">{data.members.length + data.invitations.length + 1}</span>
				</div>
				<div class="seat-body">
					<p class="seat-name">{m.household_open_seat()}</p>
					<p class="seat-note">{m.household_invite_intro()}</p>
					<form method="POST" action="?/invite" use:enhance={submitting('invite')}>
						<label>
							{m.household_invite_email_label()}
							<input
								type="email"
								name="email"
								value={form?.email ?? ''}
								autocomplete="off"
								required
								aria-invalid={form?.inviteError ? true : undefined}
								aria-describedby={form?.inviteError ? 'invite-error' : undefined}
							/>
						</label>
						{#if form?.inviteError}
							<p class="error" role="alert" id="invite-error">{form.inviteError}</p>
						{/if}
						<button type="submit" disabled={pending === 'invite'}>
							{pending === 'invite' ? m.household_sending() : m.household_invite_send()}
						</button>
					</form>
				</div>
			</li>
		{/if}
	</ol>

	{#if form?.inviteSuccess && data.invitations.length === 0}
		<p role="status" class="success manifest-foot">{form.inviteSuccess}</p>
	{/if}
	{#if form && 'cancelledEmail' in form && form.cancelledEmail}
		<p role="status" class="success manifest-foot">
			{m.household_invitation_cancelled({ email: form.cancelledEmail })}
		</p>
	{/if}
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
	<h2>{m.household_templates_title()}</h2>
	<p>{m.household_templates_intro()}</p>
	<p class="feed-count">{m.household_templates_count({ count: data.templateCount })}</p>
	<a class="button secondary" href={resolve('/(app)/household/messages')}>
		{m.household_templates_open()}
	</a>
</section>
