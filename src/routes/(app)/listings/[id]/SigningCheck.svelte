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
					<!-- Answered by the ad's warning signs, never by hand. -->
					<label class="checkbox">
						<input type="checkbox" checked={done.has(step)} disabled />
						<span>
							{openSigns === 0
								? m.signing_signs_none()
								: m.signing_signs_open({ count: openSigns })}
						</span>
					</label>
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
				<a class="tap" href="#money" onclick={oncompare}>{m.rent_compare_title()}</a>
			{/if}
			{#if onrules}
				<a class="tap" href="#money" onclick={onrules}>{m.rent_rules_title()}</a>
			{/if}
		</p>
	{/if}

	{#if done.size === steps.length}
		<p role="status"><strong>{m.signing_all()}</strong></p>
	{/if}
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

	/* What belongs to a step starts where its name does. */
	.under {
		display: block;
		margin: 0 0 0.2rem 1.6rem;
	}

	.rent a {
		display: inline-block;
		margin-right: 0.75rem;
	}
</style>
