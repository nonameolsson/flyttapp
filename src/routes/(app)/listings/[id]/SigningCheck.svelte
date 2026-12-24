<script lang="ts">
	// The check before the household pays or signs (spec 7.3). It lists what has
	// been looked at and what has not, and never says that a home is safe.
	import type { SubmitFunction } from '$app/forms';
	import { enhance } from '$app/forms';
	import { formatShortDateTime } from '#lib/listings/labels.ts';
	import { setSigningTick, signingChanges } from '#lib/listings/signing-changes.ts';
	import { parseSigningForm, type CheckStep, type SigningTick } from '#lib/listings/signing.ts';
	import type { Question } from '#lib/messages.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ContractType, SigningStep } from '#lib/supabase/database.types.ts';
	import SubletProof from './SubletProof.svelte';

	type Props = {
		listingId: string;
		contract: ContractType;
		steps: CheckStep[];
		/** The steps that count: without the signs step where the ad was not read for any. */
		counted: CheckStep[];
		/** The steps that are done, the signs step among them. */
		done: Set<CheckStep>;
		/** With the member's unsaved ticks already on them. */
		ticks: SigningTick[];
		/** How many warning signs are neither dismissed nor explained. */
		openSigns: number;
		/** Goes to where the signs are said; absent when there is nowhere to go. */
		onsigns?: (event: MouseEvent) => void;
		/** The viewing checklist has been used. */
		viewingUsed: boolean;
		/** The listing's own text and its language, for what it says about consent. */
		description: string | null;
		listingLang: 'sv' | 'en';
		/** Puts a question in the letter; null when there is none to write. */
		onask: ((questions: Question[]) => void) | null;
		/** Go to the rent comparison and the rent rules, when the page has them. */
		oncompare?: (event: MouseEvent) => void;
		onrules?: (event: MouseEvent) => void;
		userId: string;
		members: Record<string, string>;
		timeZone: string;
	};

	let {
		listingId,
		contract,
		steps,
		counted,
		done,
		ticks,
		openSigns,
		onsigns,
		viewingUsed,
		description,
		listingLang,
		onask,
		oncompare,
		onrules,
		userId,
		members,
		timeZone
	}: Props = $props();

	const label: Record<SigningStep, () => string> = {
		seen: m.signing_seen,
		landlord: m.signing_landlord,
		sublet: m.signing_sublet,
		contract: m.signing_contract
	};

	/** What the step asks for, said under its name. */
	function hint(step: SigningStep): string | null {
		switch (step) {
			case 'landlord':
				return m.signing_landlord_hint();
			case 'sublet':
				return contract === 'unknown'
					? `${m.signing_sublet_unknown()} ${m.signing_sublet_hint()}`
					: m.signing_sublet_hint();
			case 'contract':
				return m.signing_contract_hint();
			default:
				return null;
		}
	}

	/** Who ticked it and when. */
	function tickedBy(step: SigningStep): string | null {
		const tick = ticks.find((tick) => tick.step === step && tick.done);
		if (!tick) return null;
		return m.viewing_changed_by({
			who: (tick.updated_by && members[tick.updated_by]) || m.member_unknown(),
			time: formatShortDateTime(tick.updated_at, timeZone)
		});
	}

	/** The box shows what was tapped at once; a tick that is not saved is taken back. */
	function tickSubmit(step: SigningStep): SubmitFunction {
		return (input) =>
			signingChanges.submit({
				// The step too: a tick on another step does not take this one's place.
				key: [listingId, step],
				change: (form) => {
					const tick = parseSigningForm(form);
					return tick && setSigningTick(tick.step, tick.done, userId);
				},
				failed: () => m.signing_save_failed()
			})(input);
	}
</script>

<div class="signing">
	<ul class="check-steps">
		{#each steps as step (step)}
			<li>
				{#if step === 'signs'}
					<!-- Answered by the ad's warning signs, never by hand: a mark, not a box to tick.
					     The line says the same as the mark. -->
					{@const state = openSigns > 0 ? 'open' : counted.includes(step) ? 'none' : 'unread'}
					<p class="signs">
						<span class="mark {state}" aria-hidden="true">
							{state === 'open' ? '!' : state === 'none' ? '✓' : '–'}
						</span>
						<span>
							{#if state === 'open'}
								{m.signing_signs_open({ count: openSigns })}
							{:else if state === 'none'}
								{m.signing_signs_none()}
							{:else}
								{m.signing_signs_unread()}
							{/if}
						</span>
					</p>
					{#if openSigns > 0 && onsigns}
						<button type="button" class="link tap under" onclick={onsigns}>
							{m.signing_signs_show()}
						</button>
					{/if}
				{:else}
					{@const said = hint(step)}
					{@const who = tickedBy(step)}
					<form method="POST" action="?/signingCheck" use:enhance={tickSubmit(step)}>
						<input type="hidden" name="step" value={step} />
						<label class="checkbox">
							<input
								type="checkbox"
								name="done"
								checked={done.has(step)}
								aria-describedby={said ? `signing-${step}` : undefined}
								onchange={(event) => event.currentTarget.form?.requestSubmit()}
							/>
							<span>{label[step]()}</span>
						</label>
						<noscript><button type="submit" class="secondary">{m.status_save()}</button></noscript>
					</form>
					{#if said}<p class="muted small under" id="signing-{step}">{said}</p>{/if}
					{#if who}
						<p class="muted small under">{who}</p>
					{:else if step === 'seen' && viewingUsed}
						<p class="small under">{m.signing_seen_suggest()}</p>
					{/if}
					{#if step === 'sublet'}
						<div class="under"><SubletProof {description} {listingLang} {onask} /></div>
					{/if}
				{/if}
			</li>
		{/each}
	</ul>

	{#if oncompare || onrules}
		<p class="rent">
			{m.signing_rent()}
			{#if oncompare}
				<a href="#money" onclick={oncompare}>{m.rent_compare_title()}</a>
			{/if}
			{#if onrules}
				<a href="#money" onclick={onrules}>{m.rent_rules_title()}</a>
			{/if}
		</p>
	{/if}

	<!-- There before its words: a screen reader says what arrives in it. -->
	<p class="all" role="status">
		{#if done.size === counted.length}
			<strong>{counted.length === steps.length ? m.signing_all() : m.signing_all_own()}</strong>
		{/if}
	</p>
	<p class="muted small">{m.signing_disclaimer()}</p>
</div>

<style>
	/* A line stays short enough to read on a wide screen. */
	.signing {
		max-width: 65ch;
	}

	p {
		margin: 0 0 0.6rem;
		text-wrap: pretty;
	}

	p:last-child {
		margin-bottom: 0;
	}

	.check-steps {
		list-style: none;
		margin: 0 0 0.75rem;
		padding: 0;
	}

	li {
		border-bottom: 1px solid var(--color-border);
		padding-bottom: 0.4rem;
	}

	form {
		margin: 0;
	}

	/* The whole line takes a thumb. */
	label.checkbox {
		min-height: 2.75rem;
		padding-block: 0.6rem 0.25rem;
		margin: 0;
	}

	/* The signs line sits like the steps below it, with its mark where their box is. */
	.signs {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
		min-height: 2.75rem;
		margin: 0;
		padding-block: 0.6rem 0.25rem;
	}

	/* A long word breaks before it leaves the card, at large text on a small phone. */
	.signs > span:last-child,
	label.checkbox span {
		min-width: 0;
		overflow-wrap: break-word;
		hyphens: auto;
	}

	.mark {
		flex: none;
		width: 1.1rem;
		height: 1.1rem;
		margin: 0.2rem 1px 0 2px;
		border: 1px solid currentColor;
		border-radius: var(--radius);
		font-weight: 700;
		font-size: 0.85rem;
		line-height: 1rem;
		text-align: center;
	}

	.mark.none {
		color: var(--color-success);
	}

	.mark.open {
		color: var(--color-error);
	}

	.mark.unread {
		border-style: dashed;
		color: var(--color-muted);
	}

	.all:empty {
		margin: 0;
	}

	/* What belongs to a step starts where its name does. */
	.under {
		display: block;
		margin: 0 0 0.2rem 1.6rem;
	}

	/* A row each: stacked links that only look apart share their tap areas. */
	.rent a {
		display: flex;
		align-items: center;
		width: fit-content;
		min-height: 2.75rem;
	}
</style>
