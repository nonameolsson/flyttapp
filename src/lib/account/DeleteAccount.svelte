<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';

	let {
		action,
		householdName = null,
		alone = false,
		error = null
	}: {
		/** The form action that deletes the account. */
		action: string;
		/** The user's household, or null when they have none. */
		householdName?: string | null;
		/** True when the user is the household's last member, so it is deleted too. */
		alone?: boolean;
		/** The answer when deleting failed. */
		error?: string | null;
	} = $props();

	let pending = $state(false);
</script>

<!-- Deleting the account (spec 7.1, 10): tucked away, opened on purpose. -->
<section class="leave delete-account" aria-labelledby="delete-account-title">
	<details open={error ? true : undefined}>
		<summary id="delete-account-title">{m.account_delete()}</summary>
		<form
			method="POST"
			{action}
			use:enhance={() => {
				pending = true;
				return async ({ update }) => {
					await update();
					pending = false;
				};
			}}
		>
			<p>{m.account_delete_intro()}</p>
			{#if householdName && alone}
				<p>{m.account_delete_last_member({ name: householdName })}</p>
				<input type="hidden" name="delete_household" value="on" />
			{:else if householdName}
				<p>{m.account_delete_household_stays()}</p>
			{/if}
			<label class="checkbox">
				<input type="checkbox" name="confirm" required />
				{householdName && alone
					? m.account_delete_confirm_with_household({ name: householdName })
					: m.account_delete_confirm()}
			</label>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<button type="submit" class="danger" disabled={pending}>
				{pending ? m.account_deleting() : m.account_delete_button()}
			</button>
		</form>
	</details>
</section>
