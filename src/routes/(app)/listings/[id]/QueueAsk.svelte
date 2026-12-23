<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { possessive } from '#lib/listings/queue-apply.ts';
	import { BOTH_PLACES } from '#lib/listings/status.ts';
	import { confirmed } from '#lib/optimistic/optimistic.svelte.ts';

	/**
	 * Asked after "Anmäl intresse" (spec 7.3, 7.14): did they register, and with
	 * whose queue place? An answer sets Applied; the status slip takes both back.
	 */
	let {
		userId,
		members,
		queued,
		submit,
		notYet,
		onskip
	}: {
		userId: string;
		/** The household's members by id, with their names. */
		members: Record<string, string>;
		/** The members with a queue noted for this landlord. */
		queued: readonly string[];
		submit: SubmitFunction;
		/** "Not yet" saves a home that is not saved, so its last day is reminded about. */
		notYet: SubmitFunction | null;
		onskip: () => void;
	} = $props();

	let ids = $derived(Object.keys(members));
	let others = $derived(ids.filter((id) => id !== userId));

	/** A place nothing is noted about is asked about before it is recorded. */
	const lacking = (member: string) => queued.length > 0 && !queued.includes(member);

	type Choice = { value: string | null; label: string; lacks: boolean; question: () => string };
	let choices = $derived.by((): Choice[] => {
		// One member has no one's place to choose.
		if (others.length === 0)
			return [{ value: null, label: m.queue_apply_yes(), lacks: false, question: () => '' }];
		return [
			{
				value: userId,
				label: m.queue_apply_mine(),
				lacks: lacking(userId),
				question: () => m.queue_apply_confirm_mine()
			},
			...others.map((id) => ({
				value: id,
				label: possessive(members[id], getLocale()),
				lacks: lacking(id),
				question: () =>
					m.queue_apply_confirm_theirs({
						name: members[id],
						owner: possessive(members[id], getLocale())
					})
			})),
			{
				value: BOTH_PLACES,
				label: m.queue_apply_both(),
				lacks: ids.some(lacking),
				question: () => m.queue_apply_confirm_both()
			}
		];
	});
</script>

<div class="queue-ask" role="group" aria-labelledby="queue-ask-title">
	<p id="queue-ask-title">
		<strong>{m.queue_apply_asked()}</strong>
		{#if others.length > 0}{m.queue_apply_whose()}{/if}
	</p>
	<div class="choices">
		{#each choices as choice (choice.value)}
			<form
				method="POST"
				action="?/status"
				use:enhance={choice.lacks ? confirmed(choice.question, submit) : submit}
			>
				<input type="hidden" name="status" value="applied" />
				{#if choice.value}
					<input type="hidden" name="queue_place_of" value={choice.value} />
				{/if}
				<button type="submit" class="secondary">
					{choice.label}
					<!-- "Both" lacks one of two, which its button has no room to say. -->
					{#if choice.lacks && choice.value !== BOTH_PLACES}
						<span class="lacks">{m.queue_apply_no_queue()}</span>
					{/if}
				</button>
			</form>
		{/each}
		{#if notYet}
			<form method="POST" action="?/status" use:enhance={notYet}>
				<input type="hidden" name="status" value="saved" />
				<button type="submit" class="link tap">{m.queue_apply_not_yet()}</button>
			</form>
		{:else}
			<button type="button" class="link tap" onclick={onskip}>{m.queue_apply_not_yet()}</button>
		{/if}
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

	.lacks {
		display: block;
		font-size: 0.75rem;
		font-weight: 400;
		line-height: 1.1;
	}
</style>
