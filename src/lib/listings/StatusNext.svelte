<script lang="ts">
	// A saved listing's status on its tag (spec 7.3): the step that usually
	// comes next is one tap, and "Change" opens every status under the tag.
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { changeStatus, type StatusTold } from '#lib/listings/listing-changes.ts';
	import { sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { nextStep } from '#lib/listings/status.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';

	type Props = {
		id: string;
		name: string;
		status: ListingStatusName;
		viewingAt: string | null;
		/** Let by queue time: "applied" is said as "registered". */
		byQueue?: boolean;
		answerBy: string | null;
		/** The offer has a rule about signing, said before that is saved. */
		signingRule: boolean;
		panelId: string;
		open: boolean;
		pick: ListingStatusName | null;
		onchanged?: (told: StatusTold) => void;
		onfailed?: () => void;
	};

	let {
		id,
		name,
		status,
		viewingAt,
		byQueue = false,
		answerBy,
		signingRule,
		panelId,
		open = $bindable(),
		pick = $bindable(),
		onchanged,
		onfailed
	}: Props = $props();

	let next = $derived(nextStep(status));
	const nextLabel = {
		applied: m.status_next_applied,
		viewing_booked: m.status_next_viewing_booked,
		offered: m.status_next_offered,
		signed: m.status_next_signed
	} as const;

	/** A viewing needs its time, an offer may have a last day and signing one may
	    cost the queue place: the step opens the choices with it picked. */
	let opens = $derived(
		next === 'viewing_booked' || next === 'offered' || (next === 'signed' && signingRule)
	);

	const take: SubmitFunction = (input) => {
		const [before, step] = [status, next];
		// These buttons may just have taken Save's place under the finger.
		if (!step || sameTap()) return input.cancel();
		return changeStatus(
			{ id, name, status: before, viewingAt, answerBy },
			() => ({ status: step, viewing_at: null, answer_by: null }),
			{ onchanged, onfailed }
		)(input);
	};
</script>

{#if next && next !== 'saved'}
	{#if opens}
		<button
			type="button"
			class="next-step"
			aria-expanded={open && pick === next}
			aria-controls={panelId}
			onclick={() => {
				if (sameTap()) return;
				pick = next;
				open = true;
			}}
		>
			<svg viewBox="0 0 14 10" aria-hidden="true"><path d="M1 5h11M8 1l4 4-4 4" /></svg>
			{nextLabel[next]()}
		</button>
	{:else}
		<form method="POST" action="?/status" use:enhance={take}>
			<input type="hidden" name="id" value={id} />
			<input type="hidden" name="status" value={next} />
			<button type="submit" class="next-step">
				<svg viewBox="0 0 14 10" aria-hidden="true"><path d="M1 5h11M8 1l4 4-4 4" /></svg>
				{byQueue && next === 'applied' ? m.status_next_registered() : nextLabel[next]()}
			</button>
		</form>
	{/if}
{/if}
<button
	type="button"
	class="link"
	data-change-status
	aria-expanded={open}
	aria-controls={panelId}
	aria-label={m.status_change_of({ name })}
	onclick={() => {
		if (sameTap()) return;
		pick = null;
		open = !open;
	}}
>
	{m.status_change()}
</button>

<style>
	.next-step {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		min-height: 2.75rem;
		padding: 0.3rem 0.6rem;
		background: transparent;
		color: var(--color-accent);
		border: 1px solid var(--color-keyline);
		font-size: 0.9rem;
		letter-spacing: 0.05em;
		white-space: nowrap;
	}

	.next-step:active {
		background: color-mix(in srgb, var(--color-keyline) 12%, transparent);
	}

	@media (hover: hover) {
		.next-step:hover {
			background: color-mix(in srgb, var(--color-keyline) 12%, transparent);
		}
	}

	.next-step svg {
		width: 0.8rem;
		height: 0.6rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
	}
</style>
