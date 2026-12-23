<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Asked after "Anmäl intresse" (spec 7.3, 7.14): did they register, and with
	 * whose queue place? Yes sets Applied; the status slip takes both back.
	 */
	let {
		userId,
		members,
		submit,
		onskip
	}: {
		userId: string;
		/** The household's members by id, with their names. */
		members: Record<string, string>;
		submit: SubmitFunction;
		onskip: () => void;
	} = $props();

	let ids = $derived(Object.keys(members));
	/** Whose place to choose between; none to choose in a household of one. */
	let places = $derived(
		ids.length > 1 ? [userId, ...ids.filter((id) => id !== userId)] : ([null] as const)
	);
</script>

<div class="queue-ask" role="group" aria-labelledby="queue-ask-title">
	<p id="queue-ask-title">
		<strong>{m.queue_apply_asked()}</strong>
		{#if ids.length > 1}{m.queue_apply_whose()}{/if}
	</p>
	<div class="choices">
		{#each places as place (place)}
			<form method="POST" action="?/status" use:enhance={submit}>
				<input type="hidden" name="status" value="applied" />
				{#if place}<input type="hidden" name="queue_place_of" value={place} />{/if}
				<button type="submit" class="secondary">
					{place === null
						? m.queue_apply_yes()
						: place === userId
							? m.queue_apply_yes_mine()
							: m.queue_apply_yes_theirs({ name: members[place] })}
				</button>
			</form>
		{/each}
		<button type="button" class="link tap" onclick={onskip}>{m.queue_apply_not_yet()}</button>
	</div>
</div>

<style>
	.queue-ask {
		margin-top: 0.75rem;
		padding-top: 0.75rem;
		border-top: 1px dashed var(--color-keyline);
	}

	p {
		margin: 0 0 0.5rem;
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
</style>
