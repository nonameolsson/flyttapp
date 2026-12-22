<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import InvitationCard from '#lib/household/InvitationCard.svelte';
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

	/** What came of adding someone, below the seats. */
	let outcome = $state<HTMLElement>();

	/** Adding someone takes the form away with the focus in it: go on from what came of it. */
	const inviting: SubmitFunction = (input) => {
		const done = submitting('invite')(input);
		return async (answer) => {
			await (
				await done
			)?.(answer);
			await tick();
			if (!input.formElement.isConnected) outcome?.focus();
		};
	};

	const renameOpen = $derived(Boolean(form && 'renameError' in form && form.renameError));
	const leaveOpen = $derived(Boolean(form && 'leaveError' in form && form.leaveError));
	/** The last member can leave only by deleting the household. */
	const alone = $derived(data.members.length <= 1);

	/** Asks before removing a member. Done here, since `use:enhance` ignores a cancelled submit event. */
	function confirmRemove(id: string, name: string): SubmitFunction {
		const submit = submitting(`remove-${id}`);
		return (input) => {
			if (!confirm(m.household_remove_member_confirm({ name }))) return input.cancel();
			return submit(input);
		};
	}
</script>

<!-- Lets a long address wrap at the @ before it breaks anywhere else. -->
{#snippet email(address: string)}
	{@const at = address.lastIndexOf('@')}
	{#if at > 0}{address.slice(0, at)}<wbr />{address.slice(at)}{:else}{address}{/if}
{/snippet}

<svelte:head>
	<title>{m.household_title()} · {m.settings_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.household_title()}</h1>

{#if data.invitation}
	<InvitationCard
		invitation={data.invitation}
		currentHousehold={data.household.name}
		error={form && 'invitationError' in form ? form.invitationError : null}
	/>
{:else if form && 'invitationError' in form && form.invitationError}
	<p class="error" role="alert">{form.invitationError}</p>
{:else if form && 'invitationDeclined' in form}
	<p class="success" role="status">{m.invitation_declined()}</p>
{/if}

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
						{#if isYou}<span class="stamp status">{m.household_you()}</span>
						{:else if member.waitingSince}
							<span class="stamp status">{m.household_waiting()}</span>
						{/if}
					</div>
					{#if member.display_name}
						<p class="seat-meta email">{@render email(member.email)}</p>
					{:else if !member.waitingSince}
						<p class="seat-meta">
							<span class="badge muted">{m.household_no_name()}</span>
							{#if isYou}
								<a href={resolve('/(app)/settings/account')}>{m.household_add_name()}</a>
							{/if}
						</p>
					{/if}
					{#if member.waitingSince}
						<p class="seat-meta">
							{m.household_invited()}
							<span class="carbon">{formatDate(member.waitingSince)}</span>
						</p>
						<p class="seat-note">{m.household_waiting_note()}</p>
						<div class="seat-actions">
							<form
								method="POST"
								action="?/resend"
								use:enhance={submitting(`resend-${member.id}`)}
								class="inline"
							>
								<input type="hidden" name="id" value={member.id} />
								<button
									type="submit"
									class="link seat-action"
									aria-label={m.household_resend_to({ email: member.email })}
									disabled={pending === `resend-${member.id}`}
								>
									{pending === `resend-${member.id}` ? m.household_sending() : m.household_resend()}
								</button>
							</form>
							<form
								method="POST"
								action="?/withdraw"
								use:enhance={submitting(`withdraw-${member.id}`)}
								class="inline"
							>
								<input type="hidden" name="id" value={member.id} />
								<button
									type="submit"
									class="link seat-action"
									aria-label={m.household_cancel_invitation_to({ email: member.email })}
									disabled={pending === `withdraw-${member.id}`}
								>
									{pending === `withdraw-${member.id}`
										? m.household_cancelling()
										: m.household_cancel_invitation()}
								</button>
							</form>
						</div>
						{#if form && 'waitingId' in form && form.waitingId === member.id}
							{#if 'waitingError' in form}
								<p class="error" role="alert">{form.waitingError}</p>
							{:else if 'waitingSent' in form}
								<p class="success" role="status">{form.waitingSent}</p>
							{/if}
						{/if}
					{:else if !isYou}
						{@const name = member.display_name || member.email}
						<form
							method="POST"
							action="?/remove"
							use:enhance={confirmRemove(member.id, name)}
							class="inline"
						>
							<input type="hidden" name="id" value={member.id} />
							<button
								type="submit"
								class="link seat-action"
								aria-label={m.household_remove_member_named({ name })}
								disabled={pending === `remove-${member.id}`}
							>
								{pending === `remove-${member.id}`
									? m.household_removing()
									: m.household_remove_member()}
							</button>
						</form>
						{#if form && 'removeError' in form && form.removeId === member.id}
							<p class="error" role="alert">{form.removeError}</p>
						{/if}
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
						<p role="status" class="success" tabindex="-1" bind:this={outcome}>
							{form.inviteSuccess}
						</p>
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
					<form method="POST" action="?/invite" use:enhance={inviting}>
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

	{#if form?.inviteWarning}
		<p role="alert" class="error manifest-foot" tabindex="-1" bind:this={outcome}>
			{form.inviteWarning}
		</p>
	{/if}
	{#if form?.inviteSuccess && data.invitations.length === 0}
		<p role="status" class="success manifest-foot" tabindex="-1" bind:this={outcome}>
			{form.inviteSuccess}
		</p>
	{/if}
	{#if form && 'cancelledEmail' in form && form.cancelledEmail}
		<p role="status" class="success manifest-foot">
			{m.household_invitation_cancelled({ email: form.cancelledEmail })}
		</p>
	{/if}
	{#if form && 'withdrawn' in form && form.withdrawn}
		<p role="status" class="success manifest-foot">{form.withdrawn}</p>
	{/if}
	{#if form && 'removed' in form && form.removed}
		<p role="status" class="success manifest-foot">{m.household_member_removed()}</p>
	{/if}
</section>

<section class="leave" aria-labelledby="leave-title">
	<details open={leaveOpen || undefined}>
		<summary id="leave-title">{m.household_leave()}</summary>
		<form method="POST" action="?/leave" use:enhance={submitting('leave')}>
			{#if alone}
				<p>{m.household_leave_last_intro()}</p>
				<label class="checkbox">
					<input type="checkbox" name="delete_household" required />
					{m.household_leave_delete_confirm({ name: data.household.name })}
				</label>
			{:else}
				<p>{m.household_leave_intro()}</p>
			{/if}
			{#if form && 'leaveError' in form && form.leaveError}
				<p class="error" role="alert">{form.leaveError}</p>
			{/if}
			<button type="submit" class="danger" disabled={pending === 'leave'}>
				{#if pending === 'leave'}
					{m.household_leaving()}
				{:else if alone}
					{m.household_leave_delete()}
				{:else}
					{m.household_leave()}
				{/if}
			</button>
		</form>
	</details>
</section>

<style>
	.seat-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}
</style>
