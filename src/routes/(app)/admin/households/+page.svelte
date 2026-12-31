<script lang="ts" module>
	/** What is typed under "Starta ett hushåll": kept while the admin looks at another section. */
	const draft = $state({ name: '', email: '' });
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { adminTime } from '#lib/admin-dates.ts';
	import { AdminForms } from '#lib/admin-forms.svelte.ts';
	import { invitationAgeDays, isStaleInvitation } from '#lib/admin.ts';
	import { areaFromRow } from '#lib/area.ts';
	import { sourceLabel } from '#lib/listings/labels.ts';
	import { confirmed } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { AdminHousehold, FetchedSourceName } from '#lib/supabase/database.types.ts';
	import AreaForm from '../../search/AreaForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const landlordNames = $derived(new Map(data.landlords.map((l) => [l.id, l.name])));
	const source = (name: string) =>
		landlordNames.get(name) ??
		(name in sourceLabel ? sourceLabel[name as FetchedSourceName]() : name);

	/** Waiting invitations per household, oldest first (issue #116). */
	const waitingFor = (household: string) =>
		data.invitations.filter((invitation) => invitation.household_id === household);
	const waitingEmails = $derived(new Set(data.invitations.map((i) => i.email)));

	const forms = new AdminForms();

	/** Forms opened so far. A closed one is not on the page at all: there are
	 * two or more per household. */
	const opened = new SvelteSet<string>();

	/** Counts saved new areas, so the form starts afresh after each. */
	let added = $state(0);

	/** Finds a household among many by its name, a member or a town. */
	let query = $state('');
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (q === '') return data.households;
		return data.households.filter((h) =>
			[
				h.name,
				...h.members.flatMap((p) => [p.email, p.display_name]),
				...h.areas.map((a) => a.name)
			]
				.concat(waitingFor(h.id).map((i) => i.email))
				.some((text) => text?.toLowerCase().includes(q))
		);
	});

	/** Saves an area; asks first when the form's own "Ta bort" was pressed. */
	function savingArea(household: AdminHousehold, key: string, name = ''): SubmitFunction {
		const submit = forms.submit(key);
		return async (input) => {
			if (input.action.search.includes('removeArea')) {
				return confirmed(
					() => m.admin_area_remove_confirm({ name, household: household.name }),
					submit
				)(input);
			}
			const done = await submit(input);
			return async (answer) => {
				if (answer.result.type === 'success' && !name) added += 1;
				await done?.(answer);
			};
		};
	}

	/** A few households need no search. */
	const FILTER_FROM = 5;

	/** The start form stands open while something is typed in it. */
	let startOpen = $state(untrack(() => draft.name !== '' || draft.email !== ''));
	/** Whether the last household was started for an account in the list at the end. */
	let fromAccount = $state(false);

	/** Starts a household from the form at the top, whose fields empty once it worked. */
	const starting: SubmitFunction = async (input) => {
		fromAccount = false;
		const done = await forms.submit('create', { show: true })(input);
		return async (answer) => {
			await done?.(answer);
			if (answer.result.type === 'success') Object.assign(draft, { name: '', email: '' });
		};
	};

	/** What came back for one area's form, if this answer is about it. */
	function answerFor(household: string, area: string) {
		if (!form || !('areaValues' in form) || form.household !== household || form.area !== area) {
			return { values: null, errors: {}, formError: null };
		}
		return {
			values: form.areaValues ?? null,
			errors: form.areaErrors ?? {},
			formError: ('areaError' in form && form.areaError) || null
		};
	}
	const townOf = (id: number | null | undefined) =>
		data.towns.find((town) => town.id === id) ?? null;
</script>

{#snippet areaForm(household: AdminHousehold, area: AdminHousehold['areas'][number] | null)}
	{@const key = area ? `edit-${area.id}` : `add-${household.id}`}
	{@const answer = answerFor(household.id, area?.id ?? 'new')}
	<AreaForm
		area={area && areaFromRow(area)}
		town={townOf(area?.town_id)}
		catalog={data.landlords}
		{...answer}
		saved={false}
		admin={{
			household: household.id,
			submit: savingArea(household, key, area?.name),
			pending: forms.pending === key
		}}
	/>
{/snippet}

{#snippet startAnswer()}
	{#if form && 'createError' in form && form.createError}
		<p class="error" role="alert" data-answer>{form.createError}</p>
	{:else if form && 'created' in form && form.created}
		<p role="status" class="success" data-answer>{form.created}</p>
	{:else if form && 'createWarning' in form && form.createWarning}
		<p role="alert" class="warning" data-answer>{form.createWarning}</p>
	{/if}
{/snippet}

<svelte:head>
	<title>{m.admin_nav_households()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_households()}</h1>
<p class="muted">{m.admin_households_intro()}</p>

{#if form && 'householdRemoved' in form && form.householdRemoved}
	<p role="status" class="success" data-answer>{m.admin_household_removed()}</p>
{/if}

<details class="card collapsible start" bind:open={startOpen}>
	<summary><h2>{m.admin_create_title()}</h2></summary>
	<p class="muted small">{m.admin_create_hint()}</p>
	<form method="POST" action="?/createHousehold" use:enhance={starting}>
		<div class="row">
			<label>
				{m.household_name_label()}
				<input name="name" maxlength="100" required bind:value={draft.name} />
			</label>
			<label>
				{m.login_email_label()}
				<input name="email" type="email" autocomplete="off" required bind:value={draft.email} />
			</label>
		</div>
		<button type="submit" disabled={forms.pending === 'create'}>{m.admin_create_submit()}</button>
		{#if !fromAccount}{@render startAnswer()}{/if}
	</form>
</details>

{#if data.households.length > FILTER_FROM}
	<label class="filter">
		<span>{m.admin_households_filter()}</span>
		<input type="search" bind:value={query} autocomplete="off" spellcheck="false" />
	</label>
	<p class="muted small" role="status">
		{m.admin_catalog_count({ shown: shown.length, total: data.households.length })}
	</p>
{/if}

{#each shown as household (household.id)}
	{@const waiting = waitingFor(household.id)}
	<section class="card household" aria-labelledby="household-{household.id}">
		<h2 id="household-{household.id}">{household.name}</h2>
		<p class="muted small">
			{m.admin_household_meta({
				created: adminTime(household.created_at),
				listings: household.listings,
				latest: adminTime(household.last_listing_at)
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
									at: adminTime(invitation.sent_at),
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
									use:enhance={forms.submit(`resend-${key}`)}
									class="inline"
								>
									<input type="hidden" name="email" value={invitation.email} />
									<input type="hidden" name="household" value={household.id} />
									<button
										type="submit"
										class="link"
										disabled={forms.pending === `resend-${key}`}
										aria-label={m.admin_invitation_resend_named({ email: invitation.email })}
									>
										{m.admin_invitation_resend()}
									</button>
								</form>
							{/if}
							<form
								method="POST"
								action="?/cancelInvitation"
								use:enhance={confirmed(
									() =>
										invitation.kind === 'account'
											? m.admin_invitation_cancel_confirm_account({ email: invitation.email })
											: m.admin_invitation_cancel_confirm({ email: invitation.email }),
									forms.submit(`cancel-${key}`)
								)}
								class="inline"
							>
								<input type="hidden" name="email" value={invitation.email} />
								<input type="hidden" name="household" value={household.id} />
								<button
									type="submit"
									class="link"
									disabled={forms.pending === `cancel-${key}`}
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
								{#each area.landlords as landlord (landlord)}{` · ${source(landlord)}`}{/each}
							</span>
						</span>
						<details class="edit">
							<summary
								aria-label={m.admin_area_edit_named({ name: area.name })}
								onclick={() => opened.add(area.id)}
							>
								{m.admin_area_edit()}
							</summary>
							{#if opened.has(area.id)}
								{@render areaForm(household, area)}
							{/if}
						</details>
					</li>
				{/each}
			</ul>
		{/if}

		<details>
			<summary onclick={() => opened.add(household.id)}>{m.admin_area_add_title()}</summary>
			{#if opened.has(household.id)}
				{#key added}{@render areaForm(household, null)}{/key}
			{/if}
		</details>

		{#if form && 'household' in form && form.household === household.id}
			{#if 'invitationError' in form && form.invitationError}
				<p class="error" role="alert">{form.invitationError}</p>
			{:else if 'invitationResent' in form && form.invitationResent}
				<p role="status" class="success">{form.invitationResent}</p>
			{:else if 'invitationCancelled' in form && form.invitationCancelled}
				<p role="status" class="success" data-answer>{form.invitationCancelled}</p>
			{:else if 'areaError' in form && form.areaError && !('areaValues' in form)}
				<p class="error" role="alert">{form.areaError}</p>
			{:else if 'householdError' in form && form.householdError}
				<p class="error" role="alert">{form.householdError}</p>
			{:else if 'areaSaved' in form && form.areaSaved}
				<p role="status" class="success" data-answer>{m.area_saved()}</p>
			{:else if 'areaRemoved' in form && form.areaRemoved}
				<p role="status" class="success" data-answer>{m.admin_area_removed()}</p>
			{/if}
		{/if}

		{#if household.members.length === 0}
			<form
				method="POST"
				action="?/removeHousehold"
				use:enhance={confirmed(
					() => m.admin_household_remove_confirm({ name: household.name }),
					forms.submit(`household-${household.id}`)
				)}
				class="inline"
			>
				<input type="hidden" name="id" value={household.id} />
				<button
					type="submit"
					class="danger"
					disabled={forms.pending === `household-${household.id}`}
				>
					{m.admin_household_remove()}
				</button>
			</form>
		{/if}
	</section>
{/each}

<section class="card accounts" aria-labelledby="admin-accounts">
	<h2 id="admin-accounts">{m.admin_accounts_title()}</h2>
	<p class="muted small">{m.admin_accounts_hint()}</p>
	{#if fromAccount}{@render startAnswer()}{/if}
	{#each data.accounts as account (account.id)}
		<div class="account">
			<p>
				<strong>{account.display_name ?? account.email}</strong>
				{#if account.display_name}<span class="muted">{account.email}</span>{/if}
			</p>
			<p class="muted small">
				{m.admin_account_meta({
					created: adminTime(account.created_at),
					state: account.onboarded_at
						? m.admin_account_onboarded()
						: m.admin_account_not_onboarded()
				})}
				{#if account.left_household_reason}
					· {m.admin_account_left({
						reason: m[`admin_account_reason_${account.left_household_reason}`](),
						household: account.left_household_name ?? '–',
						at: adminTime(account.left_household_at)
					})}
				{/if}
			</p>
			<form
				method="POST"
				action="?/createHousehold"
				use:enhance={(input) => {
					fromAccount = true;
					return forms.submit(`account-${account.id}`, { show: true })(input);
				}}
			>
				<input type="hidden" name="email" value={account.email} />
				<label>
					{m.household_name_label()}
					<input name="name" maxlength="100" required />
				</label>
				<button type="submit" disabled={forms.pending === `account-${account.id}`}>
					{m.admin_account_start()}
				</button>
			</form>
		</div>
	{:else}
		<p class="muted">{m.admin_accounts_empty()}</p>
	{/each}
</section>

<style>
	.filter {
		display: grid;
		gap: 0.25rem;
		max-width: 24rem;
		margin-top: 1rem;
	}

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
	.invitations button.link {
		min-height: 2.75rem;
	}

	.invitation-actions {
		display: flex;
		gap: 0.75rem;
	}

	.household details :global(form) {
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
