<script lang="ts">
	// "Are you late?": a tap tells those who move when a friend will be there (spec 7.19, issue #456).
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import type { AnsweredPart } from '#lib/invite.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language } from '#lib/supabase/database.types.ts';

	type Problem = 'gone' | 'busy' | 'failed' | 'lost';

	let {
		part,
		title,
		folded = false,
		time,
		locale,
		onsent,
		onrefused
	}: {
		part: AnsweredPart;
		title: string;
		/** The title is on the fold that this is in. */
		folded?: boolean;
		/** The clock where the move is, "08:30". */
		time: string;
		locale: Language;
		/** The page has the server's new answer. */
		onsent?: () => void;
		/** The plan is no longer what the page shows. */
		onrefused?: () => Promise<void>;
	} = $props();

	const options = $derived({ locale });
	const heading = $derived(`late-${part.id}`);
	/** Counted as the database does (`say_move_late()`): from when they were to come, or from now
	 * when that has passed or is not shown to them. */
	const due = $derived(part.stay?.from ?? part.starts_at);
	const choices = $derived(
		due && time < due
			? ([
					[15, m.late_page_15],
					[30, m.late_page_30],
					[60, m.late_page_60]
				] as const)
			: ([
					[15, m.late_page_in_15],
					[30, m.late_page_in_30],
					[60, m.late_page_in_60]
				] as const)
	);
	let sending = $state(false);
	let said = $state('');
	let problem = $state<Problem | null>(null);
	const wrong = {
		gone: m.late_page_error_gone,
		busy: m.late_page_error_busy,
		failed: m.late_page_error,
		lost: m.late_page_error
	};
	const send: SubmitFunction = ({ formData }) => {
		sending = true;
		problem = null;
		said = '';
		const late = formData.get('minutes') !== '0';
		return async ({ result, update }) => {
			if (result.type === 'success') {
				await update({ reset: false });
				onsent?.();
				await tick();
				said =
					late && part.late?.to
						? m.late_page_said({ time: part.late.to }, options)
						: m.late_page_taken({}, options);
			} else {
				problem =
					result.type === 'failure' ? ((result.data?.lateProblem as Problem) ?? 'failed') : 'lost';
				if (problem === 'gone') await onrefused?.();
			}
			sending = false;
			await tick();
			document.getElementById(heading)?.focus({ preventScroll: true });
		};
	};
</script>

{#if part.late?.open || problem}
	<form class="late" class:folded method="POST" action="?/late" use:enhance={send}>
		<h3 id={heading} class:visually-hidden={folded} tabindex="-1">{title}</h3>
		<input type="hidden" name="part" value={part.id} />
		{#if part.late?.open}
			{#if part.late.to}
				<p>
					<strong>
						{part.late.to > time
							? m.late_page_said({ time: part.late.to }, options)
							: m.late_page_passed({ time: part.late.to }, options)}
					</strong>
				</p>
				<p id="{heading}-body">{m.late_page_change({}, options)}</p>
			{:else}
				<p id="{heading}-body">{m.late_page_body({}, options)}</p>
			{/if}
			<div class="ways" role="group" aria-labelledby={heading} aria-describedby="{heading}-body">
				{#each choices as [minutes, label] (minutes)}
					<button type="submit" class="secondary" name="minutes" value={minutes} disabled={sending}>
						{label({}, options)}
					</button>
				{/each}
				{#if part.late.to}
					<button type="submit" class="secondary" name="minutes" value="0" disabled={sending}>
						{m.late_page_in_time({}, options)}
					</button>
				{/if}
			</div>
		{/if}
		{#if problem}<p class="error" role="alert">{wrong[problem]({}, options)}</p>{/if}
	</form>
{/if}
<p class="visually-hidden" role="status">{part.late?.open ? said : ''}</p>

<style>
	.late {
		display: grid;
		gap: 0.5rem;
		padding-block: 0.75rem;
		border-block: 1px solid var(--color-border);
	}

	.folded {
		padding-block: 0;
		border: 0;
	}

	h3,
	p {
		margin: 0;
	}

	h3 {
		font-size: 1.05rem;
	}

	h3:focus {
		outline: none;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	/* A word in a button is never split, also with large text. */
	.ways button {
		min-height: 2.75rem;
		max-width: 100%;
		padding-inline: min(0.85rem, 4vw);
		overflow-wrap: normal;
		hyphens: manual;
	}
</style>
