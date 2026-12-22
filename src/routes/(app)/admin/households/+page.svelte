<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invitationAgeDays, isStaleInvitation } from '#lib/admin.ts';
	import { fetchText } from '#lib/landlords.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { confirmed, kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { AdminHousehold, FetchedSourceName } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type AdminArea = AdminHousehold['areas'][number];

	const locale = $derived(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');
	const formatTime = (iso: string | null) =>
		iso
			? new Date(iso).toLocaleString(locale, {
					dateStyle: 'short',
					timeStyle: 'short',
					timeZone: 'Europe/Stockholm'
				})
			: '–';

	const landlordNames = $derived(new Map(data.landlords.map((l) => [l.id, l.name])));
	const source = (name: string) =>
		landlordNames.get(name) ??
		(name in sourceLabel ? sourceLabel[name as FetchedSourceName]() : name);

	/** Waiting invitations per household, oldest first (issue #116). */
	const waitingFor = (household: string) =>
		data.invitations.filter((invitation) => invitation.household_id === household);
	const waitingEmails = $derived(new Set(data.invitations.map((i) => i.email)));

	/** The form whose request is running: its button is disabled until the answer comes back. */
	let pending = $state<string | null>(null);

	/** Forms opened so far. A closed one is not on the page at all: each lists every
	 * landlord (about 200), twice per household or more. */
	const opened = new SvelteSet<string>();

	function submitting(key: string): SubmitFunction {
		return async (input) => {
			pending = key;
			const done = await kept({ reset: false })(input);
			return async (answer) => {
				await done?.(answer);
				pending = null;
			};
		};
	}

	/** The answer stands at the end of the page, often below the screen: go to it. */
	function creating(key: string): SubmitFunction {
		return async (input) => {
			const done = await submitting(key)(input);
			return async (answer) => {
				await done?.(answer);
				if (answer.result.type === 'error') return;
				await tick();
				created?.focus({ preventScroll: true });
				created?.scrollIntoView({ block: 'center' });
			};
		};
	}
	let created = $state<HTMLElement>();
</script>

{#snippet areaFields(area?: AdminArea)}
	<div class="row">
		<label>
			{m.area_name_label()}
			<input name="name" maxlength="100" required value={area?.name ?? ''} />
		</label>
		<label>
			{m.area_center_label()}
			<input
				name="center"
				inputmode="decimal"
				placeholder="55.5565, 14.3532"
				required
				value={area ? `${area.center_lat}, ${area.center_lng}` : ''}
			/>
		</label>
	</div>
	<label class="checkbox">
		<input type="checkbox" name="qasa" checked={area ? area.qasa_area !== null : true} />
		{m.area_qasa_label()}
	</label>
	<label>
		{m.area_qasa_area_label()}
		<input
			name="qasa_area"
			maxlength="103"
			placeholder="se/…"
			value={area?.qasa_area ?? ''}
			autocapitalize="off"
			spellcheck="false"
		/>
	</label>
	{#each data.landlords as landlord (landlord.id)}
		<label class="checkbox">
			<input
				type="checkbox"
				name="landlords"
				value={landlord.id}
				checked={area?.landlords.includes(landlord.id) ?? false}
			/>
			<span>
				{m.area_landlord_option({
					landlord: landlord.name,
					municipality: landlord.municipality
				})}
				<span class="muted small">
					· {fetchText(landlord)}
				</span>
			</span>
		</label>
	{/each}
{/snippet}

<svelte:head>
	<title>{m.admin_nav_households()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_households()}</h1>
<p class="muted">{m.admin_households_intro()}</p>

{#if form && 'householdRemoved' in form && form.householdRemoved}
	<p role="status" class="success">{m.admin_household_removed()}</p>
{/if}

{#each data.households as household (household.id)}
	{@const waiting = waitingFor(household.id)}
	<section class="card household" aria-labelledby="household-{household.id}">
		<h2 id="household-{household.id}">{household.name}</h2>
		<p class="muted small">
			{m.admin_household_meta({
				created: formatTime(household.created_at),
				listings: household.listings,
				latest: formatTime(household.last_listing_at)
			})}
		</p>
		<p class="people">
			{#each household.members as member (member.email)}
				<span class="person">
					{member.display_name ? `${member.display_name} · ` : ''}{member.email}
					{#if member.admin}<span class="stamp status">{m.admin_badge()}</span>{/if}
					{#if waitingEmails.has(member.email)}
						<span class="stamp status">{m.household_waiting()}</span>
					{/if}
				</span>
			{/each}
		</p>

		{#if waiting.length > 0}
			<ul class="invitations" aria-label={m.admin_invitations_label()}>
				{#each waiting as invitation (invitation.email)}
					{@const key = `${invitation.household_id}-${invitation.email}`}
					<li>
						<span>
							<strong>{invitation.email}</strong>
							{#if isStaleInvitation(invitation.sent_at)}
								<span class="stamp">{m.admin_invitation_stale()}</span>
							{/if}
							<span class="muted small">
								· {m.admin_invitation_sent({
									at: formatTime(invitation.sent_at),
									days: invitationAgeDays(invitation.sent_at)
								})}
								· {invitation.kind === 'account'
									? m.admin_invitation_kind_account()
									: invitation.kind === 'asked'
										? m.admin_invitation_kind_asked()
										: m.admin_invitation_kind_row()}
							</span>
						</span>
						<span class="invitation-actions">
							{#if invitation.kind !== 'asked'}
								<form
									method="POST"
									action="?/resendInvitation"
									use:enhance={submitting(`resend-${key}`)}
									class="inline"
								>
									<input type="hidden" name="email" value={invitation.email} />
									<input type="hidden" name="household" value={household.id} />
									<button
										type="submit"
										class="link"
										disabled={pending === `resend-${key}`}
										aria-label={m.admin_invitation_resend_named({ email: invitation.email })}
									>
										{m.admin_invitation_resend()}
									</button>
								</form>
							{/if}
							<form
								method="POST"
								action="?/cancelInvitation"
								use:enhance={submitting(`cancel-${key}`)}
								class="inline"
							>
								<input type="hidden" name="email" value={invitation.email} />
								<input type="hidden" name="household" value={household.id} />
								<button
									type="submit"
									class="link"
									disabled={pending === `cancel-${key}`}
									aria-label={m.admin_invitation_cancel_named({ email: invitation.email })}
								>
									{m.admin_invitation_cancel()}
								</button>
							</form>
						</span>
					</li>
				{/each}
			</ul>
			{#if waiting.some((i) => i.kind === 'account')}
				<p class="muted small">{m.admin_invitation_cancel_hint()}</p>
			{/if}
		{/if}

		{#if household.areas.length === 0}
			<p class="muted">{m.admin_no_areas()}</p>
		{:else}
			<ul class="areas">
				{#each household.areas as area (area.id)}
					<li>
						<span>
							<strong>{area.name}</strong>
							<span class="muted small">
								{area.center_lat}, {area.center_lng}
								{#if area.qasa_area}· {source('qasa')} {area.qasa_area}{/if}
								{#each area.landlords as landlord (landlord)}· {source(landlord)}{/each}
							</span>
						</span>
						<form
							method="POST"
							action="?/removeArea"
							use:enhance={confirmed(
								() => m.admin_area_remove_confirm({ name: area.name, household: household.name }),
								submitting(`remove-${area.id}`)
							)}
							class="inline"
						>
							<input type="hidden" name="id" value={area.id} />
							<input type="hidden" name="household" value={household.id} />
							<button
								type="submit"
								class="link"
								disabled={pending === `remove-${area.id}`}
								aria-label={m.admin_area_remove_named({ name: area.name })}
							>
								{m.admin_area_remove()}
							</button>
						</form>
						<details class="edit">
							<summary
								aria-label={m.admin_area_edit_named({ name: area.name })}
								onclick={() => opened.add(area.id)}
							>
								{m.admin_area_edit()}
							</summary>
							{#if opened.has(area.id)}
								<form
									method="POST"
									action="?/updateArea"
									use:enhance={submitting(`edit-${area.id}`)}
								>
									<input type="hidden" name="id" value={area.id} />
									<input type="hidden" name="household" value={household.id} />
									{@render areaFields(area)}
									<button type="submit" class="secondary" disabled={pending === `edit-${area.id}`}>
										{m.area_save()}
									</button>
								</form>
							{/if}
						</details>
					</li>
				{/each}
			</ul>
		{/if}

		<details>
			<summary onclick={() => opened.add(household.id)}>{m.admin_area_add_title()}</summary>
			{#if opened.has(household.id)}
				<form method="POST" action="?/addArea" use:enhance={submitting(`add-${household.id}`)}>
					<input type="hidden" name="household" value={household.id} />
					{@render areaFields()}
					<button type="submit" class="secondary" disabled={pending === `add-${household.id}`}>
						{m.area_add()}
					</button>
				</form>
			{/if}
		</details>

		{#if form && 'household' in form && form.household === household.id}
			{#if 'invitationError' in form && form.invitationError}
				<p class="error" role="alert">{form.invitationError}</p>
			{:else if 'invitationResent' in form && form.invitationResent}
				<p role="status" class="success">{form.invitationResent}</p>
			{:else if 'invitationCancelled' in form && form.invitationCancelled}
				<p role="status" class="success">{form.invitationCancelled}</p>
			{:else if 'areaError' in form && form.areaError}
				<p class="error" role="alert">{form.areaError}</p>
			{:else if 'householdError' in form && form.householdError}
				<p class="error" role="alert">{form.householdError}</p>
			{:else if 'areaSaved' in form && form.areaSaved}
				<p role="status" class="success">{m.area_saved()}</p>
			{:else if 'areaRemoved' in form && form.areaRemoved}
				<p role="status" class="success">{m.admin_area_removed()}</p>
			{/if}
		{/if}

		{#if household.members.length === 0}
			<form
				method="POST"
				action="?/removeHousehold"
				use:enhance={confirmed(
					() => m.admin_household_remove_confirm({ name: household.name }),
					submitting(`household-${household.id}`)
				)}
				class="inline"
			>
				<input type="hidden" name="id" value={household.id} />
				<button type="submit" class="danger" disabled={pending === `household-${household.id}`}>
					{m.admin_household_remove()}
				</button>
			</form>
		{/if}
	</section>
{/each}

<section class="card accounts" aria-labelledby="admin-accounts">
	<h2 id="admin-accounts">{m.admin_accounts_title()}</h2>
	<p class="muted small">{m.admin_accounts_hint()}</p>
	{#each data.accounts as account (account.id)}
		<div class="account">
			<p>
				<strong>{account.display_name ?? account.email}</strong>
				{#if account.display_name}<span class="muted">{account.email}</span>{/if}
			</p>
			<p class="muted small">
				{m.admin_account_meta({
					created: formatTime(account.created_at),
					state: account.onboarded_at
						? m.admin_account_onboarded()
						: m.admin_account_not_onboarded()
				})}
				{#if account.left_household_reason}
					· {m.admin_account_left({
						reason: m[`admin_account_reason_${account.left_household_reason}`](),
						household: account.left_household_name ?? '–',
						at: formatTime(account.left_household_at)
					})}
				{/if}
			</p>
			<form
				method="POST"
				action="?/createHousehold"
				use:enhance={creating(`account-${account.id}`)}
			>
				<input type="hidden" name="email" value={account.email} />
				<label>
					{m.household_name_label()}
					<input name="name" maxlength="100" required />
				</label>
				<button type="submit" disabled={pending === `account-${account.id}`}>
					{m.admin_account_start()}
				</button>
			</form>
		</div>
	{:else}
		<p class="muted">{m.admin_accounts_empty()}</p>
	{/each}
</section>

<section class="card" aria-labelledby="admin-create">
	<h2 id="admin-create">{m.admin_create_title()}</h2>
	<p class="muted small">{m.admin_create_hint()}</p>
	<form method="POST" action="?/createHousehold" use:enhance={creating('create')}>
		<div class="row">
			<label>
				{m.household_name_label()}
				<input
					name="name"
					maxlength="100"
					required
					defaultValue={form && 'values' in form ? form.values?.name : ''}
				/>
			</label>
			<label>
				{m.login_email_label()}
				<input
					name="email"
					type="email"
					autocomplete="off"
					required
					defaultValue={form && 'values' in form ? form.values?.email : ''}
				/>
			</label>
		</div>
		<button type="submit" disabled={pending === 'create'}>{m.admin_create_submit()}</button>
		{#if form && 'createError' in form && form.createError}
			<p class="error" role="alert" tabindex="-1" bind:this={created}>{form.createError}</p>
		{/if}
		{#if form && 'created' in form && form.created}
			<p role="status" class="success" tabindex="-1" bind:this={created}>{form.created}</p>
		{:else if form && 'createWarning' in form && form.createWarning}
			<p role="alert" class="warning" tabindex="-1" bind:this={created}>{form.createWarning}</p>
		{/if}
	</form>
</section>

<style>
	.account {
		display: grid;
		gap: 0.25rem;
		padding-block: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	.household {
		display: grid;
		gap: 0.5rem;
	}

	.household h2,
	.household p {
		margin: 0;
	}

	.people {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		overflow-wrap: anywhere;
	}

	.areas,
	.invitations {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.areas li,
	.invitations li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
		margin: 0;
		padding: 0.3rem 0;
		border-bottom: 1px dashed var(--color-border);
	}

	/* Room for a thumb: these stand close together, and some take things away. */
	.areas button.link,
	.invitations button.link {
		min-height: 2.75rem;
	}

	.invitation-actions {
		display: flex;
		gap: 0.75rem;
	}

	.household details form {
		margin-top: 0.5rem;
	}

	/* The edit form opens on its own line below the area. */
	.areas details.edit {
		flex-basis: 100%;
	}

	.areas details.edit[open] {
		padding-bottom: 0.5rem;
	}

	.household > form.inline {
		justify-self: start;
	}
</style>
