<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import type { HouseholdInvitationToMe } from '#lib/supabase/database.types.ts';

	let {
		invitation,
		currentHousehold = null,
		error = null
	}: {
		invitation: HouseholdInvitationToMe;
		/** The household the member would leave, or null when they have none. */
		currentHousehold?: string | null;
		error?: string | null;
	} = $props();

	let busy = $state(false);
	const inviter = $derived(invitation.invited_by_name?.trim());
	const household = $derived(invitation.household_name);
</script>

<!-- An invitation to another household, answered here (spec 7.1). Used on the
     Members page and on the create-household step. -->
<section class="card invitation" aria-labelledby="invitation-title">
	<h2 id="invitation-title">
		{inviter
			? m.invitation_title({ name: inviter, household })
			: m.invitation_title_unnamed({ household })}
	</h2>
	<p>{m.invitation_intro()}</p>
	<form
		method="POST"
		action="?/acceptInvitation"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update();
				busy = false;
			};
		}}
	>
		<input type="hidden" name="id" value={invitation.id} />
		{#if currentHousehold}
			{#if invitation.deletes_household}
				<p>{m.invitation_deletes({ name: currentHousehold })}</p>
				<label class="checkbox">
					<input type="checkbox" name="delete_household" required />
					{m.household_leave_delete_confirm({ name: currentHousehold })}
				</label>
			{:else}
				<p>{m.invitation_leaves({ name: currentHousehold })}</p>
			{/if}
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="answers">
			<button type="submit" disabled={busy}>{m.invitation_accept()}</button>
			<!-- Declining needs no agreement to delete anything. -->
			<button
				type="submit"
				class="link"
				formaction="?/declineInvitation"
				formnovalidate
				disabled={busy}
			>
				{m.invitation_decline()}
			</button>
		</div>
	</form>
</section>

<style>
	h2 {
		margin-top: 0;
		overflow-wrap: anywhere;
	}

	.answers {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.25rem;
	}

	.answers button {
		min-height: 2.75rem;
	}
</style>
