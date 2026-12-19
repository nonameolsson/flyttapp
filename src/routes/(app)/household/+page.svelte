<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { SearchArea } from '#lib/area.ts';
	import { isFetched, type Landlord } from '#lib/landlords.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';
	import AreaForm from './AreaForm.svelte';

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

	const landlordById = $derived(new Map(data.landlords.map((l) => [l.id, l])));

	/** The landlords turned on for an area that the app does not fetch: check their sites. */
	function checkYourself(area: SearchArea): Landlord[] {
		return area.landlords
			.filter((id) => !isFetched(id))
			.map((id) => landlordById.get(id))
			.filter((l): l is Landlord => l !== undefined);
	}

	function sourcesOf(area: SearchArea): string {
		const names = [
			...(area.qasaArea ? [`${sourceLabel.qasa()} (${area.qasaArea})`] : []),
			...area.landlords.filter((id) => isFetched(id)).map((id) => landlordById.get(id)?.name ?? id)
		];
		return names.length > 0 ? m.area_sources({ sources: names.join(', ') }) : m.area_sources_none();
	}

	const suggestValues = $derived(
		form && 'suggestValues' in form && form.suggestValues ? form.suggestValues : null
	);
	const suggestErrors = $derived(
		form && 'suggestErrors' in form && form.suggestErrors ? form.suggestErrors : {}
	);
	const suggestOpen = $derived(
		Boolean(form && ('suggestValues' in form || 'suggested' in form || 'withdrawn' in form))
	);

	/** What an area's form shows: the values sent when it came back with errors, and its messages. */
	function areaState(area: SearchArea | null) {
		const key = area?.id ?? 'new';
		const mine = Boolean(form && 'area' in form && form.area === key);
		return {
			values: mine && form && 'areaValues' in form && form.areaValues ? form.areaValues : null,
			errors: mine && form && 'areaErrors' in form && form.areaErrors ? form.areaErrors : {},
			formError: mine && form && 'areaError' in form && form.areaError ? form.areaError : null,
			saved: mine && Boolean(form && 'areaSaved' in form && form.areaSaved)
		};
	}
</script>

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
		{@const manual = checkYourself(area)}
		<details class="area" open={(form && 'area' in form && form.area === area.id) || undefined}>
			<summary>
				<strong>{area.name}</strong>
				<span class="muted small">· {sourcesOf(area)}</span>
			</summary>
			{#if manual.length > 0}
				<p class="small">
					{m.area_check_yourself()}
					{#each manual as landlord, i (landlord.id)}
						{#if i > 0},{/if}
						{#if landlord.website}
							<a href={landlord.website} target="_blank" rel="noopener noreferrer external">
								{landlord.name}
							</a>
						{:else}{landlord.name}{/if}
					{/each}
				</p>
			{/if}
			<AreaForm
				{area}
				town={data.areaTowns[area.id] ?? null}
				catalog={data.landlords}
				{...areaState(area)}
			/>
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
			<!-- Keyed by the area count, so the form starts empty again after an area is added. -->
			{#key data.areas.length}
				<AreaForm area={null} town={null} catalog={data.landlords} {...areaState(null)} />
			{/key}
		</details>
	{:else}
		<p class="muted">{m.error_too_many_areas()}</p>
	{/if}

	<details class="area" id="suggest-landlord" open={suggestOpen || undefined}>
		<summary>{m.landlord_suggest_title()}</summary>
		<p class="muted small">{m.landlord_suggest_intro()}</p>
		<form method="POST" action="?/suggestLandlord" use:enhance={submitting('suggest')}>
			<label>
				{m.landlord_name_label()}
				<input
					name="name"
					value={suggestValues?.name ?? ''}
					maxlength="100"
					required
					aria-invalid={suggestErrors.name}
				/>
			</label>
			{#if suggestErrors.name}<p class="error" role="alert">{m.landlord_error_name()}</p>{/if}
			<label>
				{m.landlord_municipality_label()}
				<input
					name="municipality"
					value={suggestValues?.municipality ?? ''}
					maxlength="100"
					required
					aria-invalid={suggestErrors.municipality}
				/>
			</label>
			{#if suggestErrors.municipality}
				<p class="error" role="alert">{m.landlord_error_municipality()}</p>
			{/if}
			<label>
				{m.landlord_website_label()}
				<input
					name="website"
					value={suggestValues?.website ?? ''}
					inputmode="url"
					autocapitalize="off"
					spellcheck="false"
					placeholder="example.se"
					aria-invalid={suggestErrors.website}
				/>
			</label>
			{#if suggestErrors.website}
				<p class="error" role="alert">{m.landlord_error_website()}</p>
			{/if}
			{#if form && 'suggestError' in form && form.suggestError}
				<p class="error" role="alert">{form.suggestError}</p>
			{/if}
			<button type="submit" class="secondary" disabled={pending === 'suggest'}>
				{m.landlord_suggest_send()}
			</button>
			{#if form && 'suggested' in form && form.suggested}
				<p role="status" class="success">{m.landlord_suggested()}</p>
			{/if}
		</form>

		{#if data.suggestions.length > 0}
			<h3 class="suggestions-title">{m.landlord_suggestions_title()}</h3>
			<ul class="suggestions">
				{#each data.suggestions as suggestion (suggestion.id)}
					<li>
						<span>
							<strong>{suggestion.name}</strong>
							<span class="muted small">· {suggestion.municipality}</span>
						</span>
						{#if suggestion.status === 'pending'}
							<span class="stamp status">{m.landlord_status_pending()}</span>
							<form
								method="POST"
								action="?/withdrawSuggestion"
								use:enhance={submitting(`withdraw-${suggestion.id}`)}
								class="inline"
							>
								<input type="hidden" name="id" value={suggestion.id} />
								<button
									type="submit"
									class="link"
									disabled={pending === `withdraw-${suggestion.id}`}
									aria-label={m.landlord_withdraw_named({ name: suggestion.name })}
								>
									{m.landlord_withdraw()}
								</button>
							</form>
						{:else if suggestion.status === 'added'}
							<span class="stamp good">{m.landlord_status_added()}</span>
						{:else}
							<span class="stamp">{m.landlord_status_declined()}</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</details>
</section>

<section class="card">
	<h2>{m.household_templates_title()}</h2>
	<p>{m.household_templates_intro()}</p>
	<p class="feed-count">{m.household_templates_count({ count: data.templateCount })}</p>
	<a class="button secondary" href={resolve('/(app)/household/messages')}>
		{m.household_templates_open()}
	</a>
</section>

<style>
	.suggestions-title {
		margin-top: 1rem;
	}

	.suggestions {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.suggestions li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
		padding: 0.35rem 0;
		border-bottom: 1px dashed var(--color-border);
	}

	.suggestions li > span:first-child {
		flex: 1 1 12rem;
	}
</style>
