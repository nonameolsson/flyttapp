<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { possessive } from '#lib/listings/queue-apply.ts';
	import { BOTH_PLACES } from '#lib/listings/status.ts';
	import { refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';

	/** Whose queue place was used (spec 7.14), on the tag; either member can correct it. */
	let {
		changeId,
		place,
		both,
		userId,
		members,
		submit
	}: {
		/** The row of the history that holds it, once it is saved. */
		changeId: string | null;
		place: string | null;
		both: boolean;
		userId: string;
		members: Record<string, string>;
		/** The member's id, `both`, or nothing. */
		submit: (id: string, value: string) => SubmitFunction;
	} = $props();

	let picking = $state(false);
	let changeButton = $state<HTMLButtonElement>();
	let choices = $derived([
		userId,
		...Object.keys(members).filter((id) => id !== userId),
		BOTH_PLACES,
		''
	]);
	/** A member who has since left the household is not named. */
	let known = $derived(place !== null && place in members ? place : null);
	let used = $derived(both ? BOTH_PLACES : (known ?? ''));

	function label(choice: string): string {
		if (choice === '') return m.queue_apply_unknown();
		if (choice === BOTH_PLACES) return m.queue_apply_both();
		return choice === userId ? m.queue_apply_mine() : possessive(members[choice], getLocale());
	}
</script>

<div class="queue-place small">
	<p>
		<span role="status">
			{#if both}
				{m.queue_apply_used_both()}
			{:else if known === userId}
				{m.queue_apply_used_mine()}
			{:else if known}
				{m.queue_apply_used_theirs({ owner: possessive(members[known], getLocale()) })}
			{:else}
				{m.queue_apply_used_unknown()}
			{/if}
		</span>
		{#if changeId}
			<button
				bind:this={changeButton}
				type="button"
				class="link tap"
				aria-expanded={picking}
				onclick={() => (picking = !picking)}
			>
				{m.queue_apply_change()}
			</button>
		{/if}
	</p>
	{#if picking && changeId}
		<div class="choices" role="group" aria-label={m.queue_apply_group()}>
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
					<input type="hidden" name="queue_place_of" value={choice} />
					<button type="submit" class="secondary" aria-pressed={choice === used}>
						{label(choice)}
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
