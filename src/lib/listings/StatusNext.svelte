<script lang="ts">
	// A saved listing's status on its tag (spec 7.3): the step that usually
	// comes next is one tap, and "Change" opens every status under the tag.
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { listingChanges, setStatus, statusStep } from '#lib/listings/listing-changes.ts';
	import { sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { nextStep } from '#lib/listings/status.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';

	type Props = {
		id: string;
		name: string;
		status: ListingStatusName;
		panelId: string;
		open: boolean;
		pick: ListingStatusName | null;
	};

	let { id, name, status, panelId, open = $bindable(), pick = $bindable() }: Props = $props();

	let next = $derived(nextStep(status));
	const nextLabel = {
		applied: m.status_next_applied,
		viewing_booked: m.status_next_viewing_booked,
		offered: m.status_next_offered,
		signed: m.status_next_signed
	} as const;

	const take: SubmitFunction = (input) => {
		const status = next;
		// These buttons may just have taken Save's place under the finger.
		if (!status || sameTap()) return input.cancel();
		const failed = m.save_failed_for({ name });
		return listingChanges.submit({
			key: id,
			change: () => setStatus(statusStep({ status, viewing_at: null, answer_by: null }, null)),
			failed: () => failed
		})(input);
	};
</script>

{#if next && next !== 'saved'}
	{#if next === 'viewing_booked' || next === 'offered'}
		<!-- A viewing needs its time and an offer may have a last day: the step
		     opens the choices with it picked. -->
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
				{nextLabel[next]()}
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
		gap: 0.45rem;
		min-height: 2.75rem;
		padding: 0.3rem 0.75rem;
		background: transparent;
		color: var(--color-accent);
		border: 1px solid var(--color-keyline);
		font-size: 0.9rem;
		letter-spacing: 0.08em;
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
