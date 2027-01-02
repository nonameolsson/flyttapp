<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { formatAmount, formatNumber } from '#lib/listings/labels.ts';
	import {
		MAX_COST_NAME,
		MAX_PAYER_NAME,
		payerValue,
		rentForDays,
		type CostLine,
		type CostProblem
	} from '#lib/move-costs.ts';
	import { confirmed, kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { wholeNumber } from '#lib/typed-number.ts';

	/** One line of what the move costs: its amount, whether it is paid and by whom. */
	type Props = {
		/** Null for a line of the members' own that is added here. */
		line: CostLine | null;
		name: string;
		listingId: string;
		moveIn: string;
		/** The signed-in member first. */
		members: { id: string; name: string }[];
		friends: { id: string; name: string }[];
		problem: CostProblem | null;
		/** The line is saved or removed, and the page shows it. */
		ondone: (what: 'saved' | 'removed', name: string) => void;
		/** Something was typed, so the form is not to be thrown away. */
		ontyped: () => void;
		/** What was typed is still here, and the page was made anew around it. */
		onproblem: (refusal: Record<string, unknown> | undefined) => void;
	};
	let {
		line,
		name,
		listingId,
		moveIn,
		members,
		friends,
		problem,
		ondone,
		ontyped,
		onproblem
	}: Props = $props();

	const uid = $props.id();
	const kind = $derived(line?.kind ?? 'custom');
	const row = $derived(line?.row ?? null);
	const back = $derived(kind === 'old_deposit');
	const figure = (value: number | null | undefined) =>
		value === null || value === undefined ? '' : formatNumber(value);

	// What the form opens with; what is typed stays when the page is read again.
	const start = untrack(() => ({
		id: line?.row?.id ?? crypto.randomUUID(),
		seen: line?.row?.updated_at ?? '',
		own: line?.row?.paid_amount ?? line?.row?.amount ?? null
	}));
	let rent = $state(untrack(() => figure(row?.old_rent)));
	let paid = $state(untrack(() => row !== null && row.paid_amount !== null));
	let payer = $state(untrack(() => payerValue(row)));
	/** Null until the member types: then the field follows what the app knows. */
	let typed = $state<string | null>(start.own === null ? null : figure(start.own));

	/** For double rent the sum follows the rent as it is typed. */
	const guess = $derived.by(() => {
		if (kind !== 'double_rent' || !line?.overlap) return line?.guess ?? null;
		const monthly = wholeNumber(rent, 'money');
		return monthly === null ? null : rentForDays(monthly, moveIn, line.overlap.ends);
	});
	const amount = $derived(typed ?? figure(guess));
	const differs = $derived(guess !== null && wholeNumber(amount, 'money') !== guess);

	let label = $state(untrack(() => row?.name ?? ''));
	let busy = $state(false);
	/** Told that somebody else changed the line: what it says now has been seen. */
	let told = $state(false);
	let pressed: HTMLElement | null = null;
	const field = $derived(
		problem === 'amount' || problem === 'paid'
			? 'amount'
			: problem === 'rent'
				? 'rent'
				: problem === 'name' || (problem === 'personnummer' && payer !== 'friend')
					? 'name'
					: problem === 'payer' || problem === 'personnummer'
						? 'friend'
						: null
	);
	const said = $derived(
		problem &&
			{
				amount: m.costs_error_amount,
				paid: m.costs_error_paid,
				rent: m.costs_error_rent,
				name: m.costs_error_name,
				payer: m.costs_error_payer,
				personnummer: m.costs_error_personnummer,
				changed: m.costs_error_changed_line,
				full: m.costs_error_full,
				failed: m.costs_error_failed
			}[problem]()
	);
	/** What belongs to a field: what was wrong first, then its hint. */
	const about = (which: string, hint?: string) => ({
		'aria-invalid': field === which ? (true as const) : undefined,
		'aria-describedby':
			[field === which && `${uid}-error`, hint].filter(Boolean).join(' ') || undefined
	});

	const handle = (what: 'saved' | 'removed') =>
		kept({
			reset: false,
			navigate: false,
			settled: () => {
				busy = false;
				// A button that was off has lost its focus.
				void refocus(() => pressed);
			},
			after: (type, refusal) => {
				if (type === 'success') return ondone(what, name || label);
				if (refusal?.problem === 'changed') told = true;
				onproblem(refusal);
				void tick().then(() => document.getElementById(`${uid}-${field ?? 'error'}`)?.focus());
			}
		});
</script>

{#snippet error(which: string | null)}
	{#if said && field === which}
		<p class="error" role="alert" id="{uid}-error" tabindex="-1">{said}</p>
	{/if}
{/snippet}

<form
	method="POST"
	action="?/save"
	oninput={ontyped}
	use:enhance={(input) => {
		pressed = input.submitter;
		const removes = input.submitter?.hasAttribute('data-remove');
		const submit = handle(removes ? 'removed' : 'saved');
		const answer = removes
			? confirmed(() => m.costs_remove_confirm({ name }), submit)(input)
			: submit(input);
		// Not when the question was answered with a no: cancelling answers with `true`.
		busy = typeof answer === 'function';
		return answer;
	}}
>
	<input type="hidden" name="line" value={line?.key ?? 'new'} />
	<input type="hidden" name="kind" value={kind} />
	<input type="hidden" name="seen" value={told ? (row?.updated_at ?? '') : start.seen} />
	{#if kind === 'custom'}<input type="hidden" name="id" value={start.id} />{/if}
	{#if line?.home_of}<input type="hidden" name="home_of" value={line.home_of} />{/if}
	<input type="hidden" name="guess" value={guess ?? ''} />

	{#if kind === 'custom'}
		<label for="{uid}-name">{m.costs_field_name()}</label>
		<input
			id="{uid}-name"
			name="name"
			bind:value={label}
			maxlength={MAX_COST_NAME}
			required
			autocomplete="off"
			{...about('name')}
		/>
		{@render error('name')}
	{/if}
	{#if kind === 'double_rent'}
		<label for="{uid}-rent">{m.costs_field_rent()}</label>
		<input
			id="{uid}-rent"
			class="amount"
			name="old_rent"
			inputmode="numeric"
			autocomplete="off"
			bind:value={rent}
			{...about('rent')}
		/>
		{@render error('rent')}
	{/if}
	{#if kind === 'things' && !paid}
		<p class="small">
			{m.costs_things_hint()}
			<a class="tap" href={resolve('/(app)/listings/[id]/move/lists', { id: listingId })}>
				{m.costs_things_list()} →
			</a>
		</p>
	{/if}

	<label for="{uid}-amount">{m.costs_field_amount()}</label>
	<input
		id="{uid}-amount"
		class="amount"
		name="amount"
		inputmode="numeric"
		autocomplete="off"
		bind:value={() => amount, (value) => (typed = value)}
		{...about('amount', `${uid}-hint`)}
	/>
	<p class="small muted" id="{uid}-hint">
		{#if guess !== null && !amount.trim()}
			{m.costs_field_amount_empty({ amount: formatAmount(guess) })}
		{:else if guess !== null && differs}
			{m.costs_field_amount_back({ amount: formatAmount(guess) })}
		{:else if !back}
			{m.costs_field_amount_zero()}
		{/if}
	</p>
	{@render error('amount')}

	<label class="check">
		<input type="checkbox" name="paid" value="yes" bind:checked={paid} />
		{back ? m.costs_field_back() : m.costs_field_paid()}
	</label>

	{#if paid && !back}
		<label for="{uid}-payer">{m.costs_field_payer()}</label>
		<select id="{uid}-payer" name="payer" bind:value={payer}>
			<option value="">{m.costs_payer_none()}</option>
			{#each members as member, i (member.id)}
				<option value="member:{member.id}">{i === 0 ? m.costs_payer_me() : member.name}</option>
			{/each}
			{#if members.length === 2}<option value="both">{m.costs_payer_both()}</option>{/if}
			{#if friends.length > 0}
				<optgroup label={m.costs_payer_friends()}>
					{#each friends as friend (friend.id)}
						<option value="helper:{friend.id}">{friend.name}</option>
					{/each}
					<option value="friend">{m.costs_payer_friend()}</option>
				</optgroup>
			{:else}
				<option value="friend">{m.costs_payer_friend()}</option>
			{/if}
		</select>
		{#if payer === 'friend'}
			<label for="{uid}-friend">{m.costs_field_friend()}</label>
			<input
				id="{uid}-friend"
				name="payer_name"
				defaultValue={row?.payer_name ?? ''}
				maxlength={MAX_PAYER_NAME}
				autocomplete="off"
				{...about('friend', `${uid}-friend-hint`)}
			/>
			<p class="small muted" id="{uid}-friend-hint">{m.costs_field_friend_hint()}</p>
			{@render error('friend')}
		{/if}
	{/if}

	{@render error(null)}
	<div class="buttons">
		<button type="submit" disabled={busy}>
			{line ? m.costs_save() : m.costs_add_save()}
		</button>
		{#if line && kind === 'custom'}
			<button
				type="submit"
				class="link tap"
				formaction="?/remove"
				formnovalidate
				disabled={busy}
				data-remove
			>
				{m.costs_remove()}
			</button>
		{/if}
	</div>
</form>

<style>
	form {
		display: grid;
		justify-items: start;
		gap: 0.25rem;
		min-width: 0;
	}

	form > label:not(:first-of-type) {
		margin-top: 0.75rem;
	}

	form > :is(input, select) {
		width: 100%;
		max-width: 22rem;
	}

	form > .amount {
		max-width: 12rem;
	}

	p {
		margin: 0;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.check input {
		flex: none;
		width: 1.35rem;
		height: 1.35rem;
		margin: 0;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.25rem;
		margin-top: 1rem;
	}

	.buttons > button {
		margin: 0;
	}
</style>
