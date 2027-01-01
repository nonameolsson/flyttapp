<script lang="ts">
	// A home's warning signs (spec 7.9): each with the ad's own words and why it
	// matters, what to do, "we have checked" for a sign, and the household's own
	// flag. A sign is never called proof: it may be wrong, and it is about a real
	// person. A sign checked stays where it was, so nothing moves under the thumb.
	import AiWorking from '#lib/ai-work/AiWorking.svelte';
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { hasPersonnummer } from '#lib/finance/finance.ts';
	import { formatShortDate } from '#lib/listings/labels.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import { signLabel, signWhy } from '#lib/listings/warning-labels.ts';
	import {
		newRow,
		warningChanges,
		withoutRow,
		type ScamFlagRow
	} from '#lib/listings/warning-changes.ts';
	import { listedSigns, openSigns, type WarningSign } from '#lib/listings/warning-signs.ts';
	import type { Question } from '#lib/messages.ts';
	import { confirmed, refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		listingId,
		userId,
		signs,
		rows,
		memberName,
		listingLang,
		timeZone,
		checked,
		looked,
		reading,
		oncompare,
		onask,
		onhide
	}: {
		listingId: string;
		userId: string;
		/** Every sign the rules find, dismissed ones too. */
		signs: WarningSign[];
		rows: ScamFlagRow[];
		memberName: (id: string | null) => string;
		listingLang: 'sv' | 'en';
		timeZone: string;
		/** The home comes from a source the app looks for signs in. */
		checked: boolean;
		/** There was a text to look in, too: only then does finding nothing say anything. */
		looked: boolean;
		/** The ad is being read now. */
		reading: boolean;
		/** Opens the rent comparison, which the low rent rests on. */
		oncompare: (event: MouseEvent) => void;
		/** Puts questions in the letter; null when there is no letter left to write. */
		onask: ((questions: Question[]) => void) | null;
		/** Sends the form that hides the home; null when it is hidden already. */
		onhide: SubmitFunction | null;
	} = $props();

	let listed = $derived(listedSigns(signs, rows));
	let flag = $derived(rows.find((row) => row.sign === null));
	let warned = $derived(openSigns(signs, rows).length > 0 || flag !== undefined);
	/** Something was found, or flagged: it is listed, checked or not. */
	let found = $derived(listed.length > 0 || flag !== undefined);
	let left = $derived(listed.some((sign) => sign.state !== 'checked'));

	let flagging = $state(false);
	let reason = $state('');
	let problem = $state<'personnummer' | 'empty' | null>(null);
	let box = $state<HTMLDivElement>();
	/** What a screen reader is told has changed. */
	let said = $state('');

	/** A sign's name inside a sentence, or after a button's own words. */
	const inText = (sign: WarningSign) => signLabel[sign.kind]().toLocaleLowerCase();

	const askForViewing = () =>
		onask?.(
			[m.question_viewing, m.question_who].map((question) => ({
				sv: question({}, { locale: 'sv' }),
				en: question({}, { locale: 'en' })
			}))
		);

	function checkedBy(key: string): string {
		const row = rows.find((other) => other.sign === key);
		if (!row) return '';
		// One full stop, whether or not the month ends in one.
		const date = formatShortDate(row.created_at, timeZone).replace(/\.$/, '');
		return row.created_by === userId
			? m.warning_checked_you({ date })
			: m.warning_checked_by({ who: memberName(row.created_by), date });
	}

	function change(
		to: (rows: ScamFlagRow[]) => ScamFlagRow[],
		failed: () => string,
		saying: () => string,
		hooks: { onstart?: () => void; onfailed?: () => void } = {}
	) {
		const id = listingId;
		return warningChanges.submit({
			key: id,
			change: () => to,
			onstart: () => {
				said = saying();
				hooks.onstart?.();
			},
			onfailed: () => {
				said = '';
				hooks.onfailed?.();
			},
			failed
		});
	}

	/** The button pressed is gone: on to the one that took its place, on screen. */
	async function onward(selector: string) {
		await tick();
		await refocus(() => box?.querySelector<HTMLElement>(selector));
		document.activeElement?.scrollIntoView({ block: 'nearest' });
	}
	const signButton = (key: string) => `li[data-sign="${CSS.escape(key)}"] button`;
</script>

<div class="warnings" bind:this={box}>
	<p class="visually-hidden" role="status">{said}</p>
	{#if found}
		<!-- What matters most comes first, before the signs are read. -->
		<p class="first">{m.warning_do_pay()}</p>
		<ul class="signs">
			{#if flag}
				<li data-flag>
					<strong>{m.warning_flagged_by({ who: memberName(flag.created_by) })}</strong>
					<p class="reason">{flag.reason}</p>
					<form
						method="POST"
						action="?/unflag"
						use:enhance={confirmed(
							() =>
								m.warning_unflag_confirm({
									who: memberName(flag?.created_by ?? null),
									reason: flag?.reason ?? ''
								}),
							(input) => {
								if (sameTap()) return input.cancel();
								const answer = change(withoutRow(null), m.save_failed, () =>
									m.warning_unflag_said()
								)(input);
								void onward('[data-flag-button]');
								return answer;
							}
						)}
					>
						<button type="submit" class="link">{m.warning_unflag()}</button>
					</form>
				</li>
			{/if}
			{#each listed as sign (sign.key)}
				<li data-sign={sign.key} class={sign.state}>
					<strong>{signLabel[sign.kind]()}</strong>
					{#if sign.byAi}<span class="muted small by-ai"><AiMark />{m.warning_by_ai()}</span>{/if}
					{#if sign.quote}
						<q lang={textLanguage(sign.quote, listingLang)}>{sign.quote}</q>
					{:else if sign.kind === 'low_rent'}
						<p class="reason">
							{m.warning_low_rent_detail()}
							<a href="#money" onclick={oncompare}>{m.warning_low_rent_link()}</a>
						</p>
					{/if}
					<p class="why muted small">{signWhy[sign.kind]()}</p>
					{#if sign.state === 'alone'}
						<p class="small">{m.warning_alone()}</p>
					{/if}
					{#if sign.state === 'checked'}
						<form
							method="POST"
							action="?/restore"
							use:enhance={(input) => {
								if (sameTap()) return input.cancel();
								const answer = change(withoutRow(sign.key), m.save_failed, () =>
									m.warning_restored_said({ sign: inText(sign) })
								)(input);
								void onward(signButton(sign.key));
								return answer;
							}}
						>
							<input type="hidden" name="sign" value={sign.key} />
							<button type="submit" class="link">
								{m.warning_restore()}<span class="visually-hidden">: {inText(sign)}</span>
							</button>
							<span class="muted small">{checkedBy(sign.key)}</span>
						</form>
					{:else}
						<form
							method="POST"
							action="?/dismiss"
							use:enhance={(input) => {
								if (sameTap()) return input.cancel();
								const answer = change(newRow(sign.key, null, userId), m.save_failed, () =>
									m.warning_dismissed_said({ sign: inText(sign) })
								)(input);
								void onward(signButton(sign.key));
								return answer;
							}}
						>
							<input type="hidden" name="sign" value={sign.key} />
							<button type="submit" class="link">
								{m.warning_dismiss()}<span class="visually-hidden">: {inText(sign)}</span>
							</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if warned}
		<p class="todo-title">{m.warning_do_title()}</p>
		<ul class="todo">
			<li>{m.warning_do_view()}</li>
			<li>{m.warning_do_who()}</li>
			<li>{m.warning_do_send()}</li>
		</ul>
		{#if onask || onhide}
			<div class="next">
				{#if onask}
					<button type="button" class="secondary" onclick={askForViewing}>
						{m.warning_ask_viewing()}
					</button>
				{/if}
				{#if onhide}
					<form method="POST" action="?/hide" use:enhance={onhide}>
						<button type="submit" class="link">{m.warning_hide()}</button>
					</form>
				{/if}
			</div>
		{/if}
		<p class="small">
			{m.warning_paid()}
			<a
				href="https://polisen.se/utsatt-for-brott/polisanmalan/bedragerier/bedragerier/"
				target="_blank"
				rel="noopener noreferrer"
			>
				{m.warning_paid_link()}
			</a>
		</p>
	{:else if !found}
		{#if checked && looked && reading}
			<AiWorking text={m.warning_reading()} />
		{:else}
			<p>
				{#if !checked}
					{m.warning_unread_source()}
				{:else if !looked}
					{m.warning_unread_text()}
				{:else}
					{m.warning_none()}
				{/if}
			</p>
		{/if}
	{:else if !left}
		<p>{m.warning_all_checked()}</p>
	{/if}
	{#if found}
		<p class="muted small">{m.warning_not_proof()}</p>
	{/if}

	{#if !flag}
		{#if flagging}
			<form
				class="flag-form"
				method="POST"
				action="?/flag"
				use:enhance={(input) => {
					const text = reason.trim();
					problem = !text ? 'empty' : hasPersonnummer(text) ? 'personnummer' : null;
					if (problem || sameTap()) return input.cancel();
					const answer = change(
						newRow(null, text, userId),
						m.warning_flag_failed,
						() => m.warning_flag_said(),
						{
							onstart: () => (flagging = false),
							// What was written comes back with the form.
							onfailed: () => (flagging = true)
						}
					)(input);
					void onward('[data-flag] button');
					return answer;
				}}
			>
				<label>
					{m.warning_reason_label()}
					<textarea
						name="reason"
						rows="3"
						maxlength="500"
						bind:value={reason}
						aria-invalid={problem ? true : undefined}
						aria-describedby={problem ? 'flag-problem' : undefined}></textarea>
				</label>
				{#if problem}
					<p class="error" id="flag-problem" role="alert">
						{problem === 'empty' ? m.warning_reason_empty() : m.warning_reason_personnummer()}
					</p>
				{/if}
				<div class="buttons">
					<button type="submit" class="secondary">{m.warning_flag_save()}</button>
					<button
						type="button"
						class="link"
						onclick={() => {
							flagging = false;
							problem = null;
							void onward('[data-flag-button]');
						}}
					>
						{m.warning_cancel()}
					</button>
				</div>
			</form>
		{:else}
			<button
				type="button"
				class="secondary flag-button"
				data-flag-button
				onclick={() => {
					flagging = true;
					void refocus(() => box?.querySelector<HTMLElement>('textarea'));
				}}
			>
				{m.warning_flag()}
			</button>
		{/if}
	{/if}
</div>

<style>
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Long words break at large text on a small phone. */
	.warnings {
		overflow-wrap: break-word;
		hyphens: auto;
	}

	.first {
		margin: 0 0 0.75rem;
		font-weight: 700;
	}

	.signs li + li {
		margin-top: 0.75rem;
		padding-top: 0.75rem;
		border-top: 1px dashed var(--color-keyline);
	}

	/* Checked: still there, and quieter. */
	.signs li.checked strong,
	.signs li.checked q {
		color: var(--color-muted);
	}

	.by-ai {
		margin-left: 0.4rem;
	}

	q {
		display: block;
		margin-top: 0.2rem;
		font-style: italic;
		overflow-wrap: anywhere;
	}

	.why {
		margin: 0.2rem 0 0;
	}

	.signs li > p.small:not(.why) {
		margin: 0.2rem 0 0;
	}

	.reason {
		margin: 0.2rem 0 0;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	li form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
	}

	li button.link {
		min-height: 2.75rem;
		scroll-margin-block: 5rem;
	}

	.todo-title {
		margin: 0.75rem 0 0.25rem;
		font-weight: 700;
	}

	.todo {
		padding-left: 1.2rem;
		list-style: disc;
	}

	.next {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1rem;
		margin-top: 0.75rem;
	}

	.next button {
		min-height: 2.75rem;
	}

	/* A long label wraps inside the card. */
	.warnings button.secondary {
		max-width: 100%;
		white-space: normal;
	}

	.flag-button {
		min-height: 2.75rem;
		margin-top: 0.75rem;
		scroll-margin-block: 5rem;
	}

	.flag-form {
		margin-top: 0.75rem;
	}

	.flag-form label {
		display: block;
	}

	textarea {
		display: block;
		width: 100%;
		margin-top: 0.25rem;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0.5rem;
	}

	.buttons button {
		min-height: 2.75rem;
	}
</style>
