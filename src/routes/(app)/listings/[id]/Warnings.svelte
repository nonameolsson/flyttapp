<script lang="ts">
	// A home's warning signs (spec 7.9): each with the ad's own words, what to
	// do, "we have checked" for a sign, and the household's own flag. A sign is
	// never called proof: it may be wrong, and it is about a real person.
	import { enhance } from '$app/forms';
	import { hasPersonnummer } from '#lib/finance/finance.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import { signLabel } from '#lib/listings/warning-labels.ts';
	import {
		newRow,
		warningChanges,
		withoutRow,
		type ScamFlagRow
	} from '#lib/listings/warning-changes.ts';
	import { openSigns, type WarningSign } from '#lib/listings/warning-signs.ts';
	import { refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		listingId,
		userId,
		signs,
		rows,
		memberName,
		listingLang,
		oncompare
	}: {
		listingId: string;
		userId: string;
		/** Every sign the rules find, dismissed ones too. */
		signs: WarningSign[];
		rows: ScamFlagRow[];
		memberName: (id: string | null) => string;
		listingLang: 'sv' | 'en';
		/** Opens the rent comparison, which the low rent rests on. */
		oncompare: (event: MouseEvent) => void;
	} = $props();

	let open = $derived(openSigns(signs, rows));
	// Not every sign left out is one somebody has checked: what an ad leaves out
	// is not shown alone.
	let dismissed = $derived(signs.filter((sign) => rows.some((row) => row.sign === sign.key)));
	let flag = $derived(rows.find((row) => row.sign === null));
	let warned = $derived(open.length > 0 || flag !== undefined);

	let flagging = $state(false);
	let reason = $state('');
	let problem = $state<'personnummer' | 'empty' | null>(null);
	let box = $state<HTMLDivElement>();
	/** What a screen reader is told: the sign tapped is gone from where it stood. */
	let said = $state('');

	/** A sign's name inside a sentence, or after a button's own words. */
	const inText = (sign: WarningSign) => signLabel[sign.kind]().toLocaleLowerCase();

	function change(
		to: (rows: ScamFlagRow[]) => ScamFlagRow[],
		failed: () => string,
		hooks: { onstart?: () => void; onfailed?: () => void } = {}
	) {
		const id = listingId;
		return warningChanges.submit({
			key: id,
			change: () => to,
			...hooks,
			failed
		});
	}

	/** The button pressed is gone at the tap: on to the next thing in the box. */
	const onward = () => void refocus(() => box?.querySelector<HTMLElement>('button'));
</script>

<div class="warnings" bind:this={box}>
	<p class="visually-hidden" role="status">{said}</p>
	{#if warned}
		<ul class="signs">
			{#if flag}
				<li>
					<strong>{m.warning_flagged_by({ who: memberName(flag.created_by) })}</strong>
					<p class="reason">{flag.reason}</p>
					<form
						method="POST"
						action="?/unflag"
						use:enhance={(input) => {
							if (sameTap()) return input.cancel();
							const answer = change(withoutRow(null), m.save_failed)(input);
							onward();
							return answer;
						}}
					>
						<button type="submit" class="link">{m.warning_unflag()}</button>
					</form>
				</li>
			{/if}
			{#each open as sign (sign.key)}
				<li>
					<strong>{signLabel[sign.kind]()}</strong>
					{#if sign.byAi}<span class="muted small by-ai">{m.warning_by_ai()}</span>{/if}
					{#if sign.quote}
						<q lang={textLanguage(sign.quote, listingLang)}>{sign.quote}</q>
					{:else if sign.kind === 'low_rent'}
						<p class="reason">
							{m.warning_low_rent_detail()}
							<a href="#money" onclick={oncompare}>{m.warning_low_rent_link()}</a>
						</p>
					{/if}
					<form
						method="POST"
						action="?/dismiss"
						use:enhance={(input) => {
							if (sameTap()) return input.cancel();
							const answer = change(newRow(sign.key, null, userId), m.save_failed, {
								onstart: () => (said = m.warning_dismissed_said({ sign: inText(sign) })),
								onfailed: () => (said = '')
							})(input);
							onward();
							return answer;
						}}
					>
						<input type="hidden" name="sign" value={sign.key} />
						<button type="submit" class="link">
							{m.warning_dismiss()}<span class="visually-hidden">: {inText(sign)}</span>
						</button>
					</form>
				</li>
			{/each}
		</ul>

		<p class="todo-title">{m.warning_do_title()}</p>
		<ul class="todo">
			<li>{m.warning_do_view()}</li>
			<li>{m.warning_do_pay()}</li>
			<li>{m.warning_do_who()}</li>
		</ul>
	{:else}
		<p>{dismissed.length > 0 ? m.warning_all_checked() : m.warning_none()}</p>
	{/if}

	{#if dismissed.length > 0}
		<ul class="dismissed">
			{#each dismissed as sign (sign.key)}
				{@const row = rows.find((other) => other.sign === sign.key)}
				<li>
					<span class="muted small">
						{m.warning_checked_by({
							who: memberName(row?.created_by ?? null),
							sign: inText(sign)
						})}
					</span>
					<form
						method="POST"
						action="?/restore"
						use:enhance={(input) => {
							if (sameTap()) return input.cancel();
							const answer = change(withoutRow(sign.key), m.save_failed, {
								onstart: () => (said = m.warning_restored_said({ sign: inText(sign) })),
								onfailed: () => (said = '')
							})(input);
							onward();
							return answer;
						}}
					>
						<input type="hidden" name="sign" value={sign.key} />
						<button type="submit" class="link">
							{m.warning_restore()}<span class="visually-hidden">: {inText(sign)}</span>
						</button>
					</form>
				</li>
			{/each}
		</ul>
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
					const answer = change(newRow(null, text, userId), m.warning_flag_failed, {
						onstart: () => (flagging = false),
						// What was written comes back with the form.
						onfailed: () => (flagging = true)
					})(input);
					onward();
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
							onward();
						}}
					>
						{m.warning_cancel()}
					</button>
				</div>
			</form>
		{:else}
			<button
				type="button"
				class="secondary"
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

	.signs li + li {
		margin-top: 0.75rem;
		padding-top: 0.75rem;
		border-top: 1px dashed var(--color-keyline);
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

	.reason {
		margin: 0.2rem 0 0;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	li button.link {
		min-height: 2.75rem;
	}

	.todo-title {
		margin: 0.75rem 0 0.25rem;
		font-weight: 700;
	}

	.todo {
		padding-left: 1.2rem;
		list-style: disc;
	}

	.dismissed {
		margin-top: 0.75rem;
		padding-top: 0.5rem;
		border-top: 1px dashed var(--color-keyline);
	}

	.dismissed li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
	}

	.warnings > button {
		min-height: 2.75rem;
		margin-top: 0.75rem;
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
