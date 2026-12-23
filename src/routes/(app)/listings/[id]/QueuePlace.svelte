<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';

	/** Whose queue place the application used (spec 7.14), beside the status; either member can correct it. */
	let {
		changeId,
		place,
		userId,
		members,
		submit
	}: {
		/** The "applied" row of the history that holds it. */
		changeId: string;
		place: string | null;
		userId: string;
		members: Record<string, string>;
		submit: (id: string, member: string | null) => SubmitFunction;
	} = $props();

	let picking = $state(false);
	let changeButton = $state<HTMLButtonElement>();
	let choices = $derived([userId, ...Object.keys(members).filter((id) => id !== userId), null]);
	/** A member who has since left the household is not named. */
	let known = $derived(place !== null && place in members ? place : null);
</script>

<div class="queue-place small">
	<p>
		{#if known === userId}
			{m.queue_apply_used_mine()}
		{:else if known}
			{m.queue_apply_used_theirs({ name: members[known] })}
		{:else}
			{m.queue_apply_used_unknown()}
		{/if}
		<button
			bind:this={changeButton}
			type="button"
			class="link tap"
			aria-expanded={picking}
			onclick={() => (picking = !picking)}
		>
			{m.queue_apply_change()}
		</button>
	</p>
	{#if picking}
		<div class="choices">
			{#each choices as choice (choice)}
				<form
					method="POST"
					action="?/queuePlace"
					use:enhance={(input) => {
						if (sameTap()) return input.cancel();
						picking = false;
						// The choices fold away: the keyboard goes back to "Change".
						void refocus(() => changeButton);
						return submit(changeId, choice)(input);
					}}
				>
					<input type="hidden" name="id" value={changeId} />
					<input type="hidden" name="queue_place_of" value={choice ?? ''} />
					<button type="submit" class="secondary" aria-pressed={choice === known}>
						{choice === null
							? m.queue_apply_unknown()
							: choice === userId
								? m.queue_apply_mine()
								: members[choice]}
					</button>
				</form>
			{/each}
		</div>
	{/if}
</div>

<style>
	p {
		margin: 0.5rem 0 0;
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}

	/* The place in use, filled like a pressed chip. */
	button.secondary[aria-pressed='true'] {
		color: var(--color-surface);
		border-color: var(--color-text);
		background: var(--color-text);
	}
</style>
