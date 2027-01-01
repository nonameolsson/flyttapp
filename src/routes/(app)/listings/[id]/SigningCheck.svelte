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
		/** The count said on the closed row, here again at the top of the open one. */
		answer: string;
		/** The steps that are done, the signs step among them. */
		done: Set<CheckStep>;
		/** With the member's unsaved ticks already on them. */
		ticks: SigningTick[];
		/** How many warning signs are neither dismissed nor explained. */
		openSigns: number;
		/** The household has flagged the home itself. */
		flagged: boolean;
		/** The app has read the ad for warning signs. */
		looked: boolean;
		/** Signs were found, and a member has dismissed them. */
		dismissed: boolean;
		/** Goes to where the signs are said, and where a home is flagged. */
		onsigns: (event: MouseEvent) => void;
		/** The viewing checklist has been used. */
		viewingUsed: boolean;
		/** The listing's own text and its language, for what it says about consent. */
		description: string | null;
		listingLang: 'sv' | 'en';
		/** Puts a question in the letter; null when there is none to write. */
		onask: ((questions: Question[]) => void) | null;
		/** Whether the letter already holds a question. */
		inLetter: (question: Question) => boolean;
		/** How the rent stands beside similar homes', when they can be compared. */
		rentLine: string | null;
		/** Go to the rent comparison and the rent rules, when the page has them. */
		oncompare?: (event: MouseEvent) => void;
		/** Goes to who has to agree to a second-hand letting. */
		onconsent?: (event: MouseEvent) => void;
		/** Goes to what a second-hand rent may be. */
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
		answer,
		done,
		ticks,
		openSigns,
		flagged,
		looked,
		dismissed,
		onsigns,
		viewingUsed,
		description,
		listingLang,
		onask,
		inLetter,
		rentLine,
		oncompare,
		onconsent,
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

	/** Who last ticked or unticked it, and when. */
	function changedBy(step: SigningStep): string | null {
		const tick = ticks.find((tick) => tick.step === step);
		if (!tick) return null;
		const said = {
			who: (tick.updated_by && members[tick.updated_by]) || m.member_unknown(),
			time: formatShortDateTime(tick.updated_at, timeZone)
		};
		return tick.done ? m.signing_ticked_by(said) : m.signing_unticked_by(said);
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
				failed: () => m.signing_save_failed({ step: label[step]() }),
				retry: true
			})(input);
	}
</script>

<div class="signing">
	<p class="count" role="status">{answer}</p>
	<ul class="check-steps">
		{#each steps as step (step)}
			<li>
				{#if step === 'signs'}
					<!-- Answered by the ad's warning signs, never by hand: a mark, not a box to tick.
					     No green tick: finding nothing does not say that the ad is fine. -->
					{@const wrong = openSigns > 0 || flagged}
					<div class="signs">
						<span class="mark" class:wrong aria-hidden="true">{wrong ? '!' : '–'}</span>
						<div class="said">
							{#if openSigns > 0}
								<p>{m.signing_signs_open({ count: openSigns })}</p>
							{/if}
							{#if flagged}
								<p>{m.signing_signs_flagged()}</p>
							{/if}
							{#if !looked}
								<p>{m.signing_signs_unread()}</p>
							{:else if !wrong}
								<p>{dismissed ? m.signing_signs_seen() : m.signing_signs_none()}</p>
							{/if}
						</div>
					</div>
					<button type="button" class="link tap under" onclick={onsigns}>
						{openSigns > 0
							? m.signing_signs_show({ count: openSigns })
							: flagged
								? m.signing_flag_show()
								: m.signing_signs_flag()}
					</button>
				{:else}
					{@const said = hint(step)}
					{@const who = changedBy(step)}
					{@const described = [said && `signing-${step}`, who && `signing-${step}-by`]
						.filter(Boolean)
						.join(' ')}
					<form method="POST" action="?/signingCheck" use:enhance={tickSubmit(step)}>
						<input type="hidden" name="step" value={step} />
						<label class="checkbox">
							<input
								type="checkbox"
								name="done"
								checked={done.has(step)}
								aria-describedby={described || undefined}
								onchange={(event) => event.currentTarget.form?.requestSubmit()}
							/>
							<span>{label[step]()}</span>
						</label>
						<noscript><button type="submit" class="secondary">{m.status_save()}</button></noscript>
					</form>
					{#if said}<p class="muted small under" id="signing-{step}">{said}</p>{/if}
					{#if who}
						<p class="muted small under" id="signing-{step}-by">{who}</p>
					{:else if step === 'seen' && viewingUsed}
						<p class="small under">{m.signing_seen_suggest()}</p>
					{/if}
					{#if step === 'sublet'}
						<div class="under">
							<SubletProof {description} {listingLang} {onask} {inLetter} {onconsent} />
						</div>
					{/if}
				{/if}
			</li>
		{/each}
	</ul>

	{#if oncompare || onrules}
		<div class="rent">
			<p>{rentLine ?? m.signing_rent()}</p>
			<p class="ways">
				{#if oncompare}
					<a href="#money" onclick={oncompare}>{m.signing_rent_compare()}</a>
				{/if}
				{#if onrules}
					<a href="#money" onclick={onrules}>{m.rent_rules_rent_title()}</a>
				{/if}
			</p>
		</div>
	{/if}

	{#if done.size === counted.length}
		<!-- What was checked and what that cannot say, at one weight. -->
		<p class="all">
			{counted.length === steps.length ? m.signing_all() : m.signing_all_own()}
			{m.signing_disclaimer()}
		</p>
	{:else}
		<p class="muted small">{m.signing_disclaimer()}</p>
	{/if}
</div>

<style>
	/* A line stays short enough to read on a wide screen. */
	.signing {
		max-width: 65ch;
		container-type: inline-size;
	}

	p {
		margin: 0 0 0.6rem;
		text-wrap: pretty;
	}

	p:last-child {
		margin-bottom: 0;
	}

	.count {
		font-weight: 700;
		margin-bottom: 0.25rem;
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

	/* The box grows with the phone's text size, as the words beside it do. */
	label.checkbox input {
		flex: none;
		width: 1.1rem;
		height: 1.1rem;
	}

	/* The signs line sits like the steps below it, with its mark where their box is. */
	.signs {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
		min-height: 2.75rem;
		padding-block: 0.6rem 0.25rem;
	}

	/* A long word breaks before it leaves the card, at large text on a small phone. */
	.count,
	.said,
	.ways a,
	label.checkbox span {
		min-width: 0;
		overflow-wrap: break-word;
		hyphens: auto;
	}

	.said p {
		margin-bottom: 0.25rem;
	}

	.said p:last-child {
		margin-bottom: 0;
	}

	/* A bare sign, so that it is not taken for a box to tick. */
	.mark {
		flex: none;
		width: 1.1rem;
		margin: 0 1px 0 2px;
		color: var(--color-muted);
		font-weight: 700;
		text-align: center;
	}

	.mark.wrong {
		color: var(--color-error);
	}

	/* What belongs to a step starts where its name does. */
	.under {
		display: block;
		margin: 0 0 0.2rem 1.6rem;
	}

	/* Too narrow for an indent: large text on a small phone. */
	@container (max-width: 16rem) {
		.under {
			margin-left: 0;
		}
	}

	.rent {
		margin-bottom: 0.6rem;
	}

	.rent p {
		margin: 0;
	}

	/* Side by side with room between, each the height of a thumb. */
	.ways {
		display: flex;
		flex-wrap: wrap;
		column-gap: 1.5rem;
	}

	.ways a {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
	}
</style>
