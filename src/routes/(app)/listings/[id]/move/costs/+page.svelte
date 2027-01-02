<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { formatAmount, listingName } from '#lib/listings/labels.ts';
	import {
		balanceOf,
		costsOf,
		friendName,
		settledWith,
		sumCosts,
		type Balance,
		type CostLine,
		type CostProblem
	} from '#lib/move-costs.ts';
	import { genitive, nearDate } from '#lib/move-plan.ts';
	import { todayIn } from '#lib/queues.ts';
	import { fresh } from '#lib/optimistic/fresh.ts';
	import { kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ProgressBar from '#lib/ProgressBar.svelte';
	import CostForm from './CostForm.svelte';
	import type { PageProps } from './$types';

	/**
	 * What the move costs (issue #425, spec 7.19): the sum first, then who owes
	 * whom once somebody has paid, then the lines, each changed where it stands.
	 */
	let { data, form }: PageProps = $props();

	const language = $derived(getLocale());
	const costs = $derived(costsOf(data));
	const sum = $derived(sumCosts(costs));
	const ids = $derived(data.members.map(({ id }) => id));
	const balance = $derived(balanceOf(data.rows, ids));
	/** Ticked on the list, where nobody says who paid. */
	const bought = $derived(
		costs.lines.find(({ kind, row }) => kind === 'things' && row?.paid_amount == null)?.paid ?? 0
	);
	const two = $derived(data.members.length === 2);
	const nameOf = (id: string | null) =>
		data.members.find((member) => member.id === id)?.name ?? m.member_unknown();
	const known = $derived(sum.total > 0 || sum.missing.length < costs.lines.length);
	const list = (names: string[]) =>
		new Intl.ListFormat(language === 'sv' ? 'sv-SE' : 'en-GB').format(names);

	/** "Dubbel hyra, Sams gamla bostad": whose it is only when the members leave different homes. */
	function nameOfLine({ kind, home_of, row }: CostLine): string {
		const owner = home_of ? genitive(nameOf(home_of), language) : '';
		const mine = home_of === data.userId;
		switch (kind) {
			case 'custom':
				return row?.name ?? '';
			case 'double_rent':
				return !home_of || !two
					? m.costs_kind_double_rent()
					: mine
						? m.costs_kind_double_rent_mine()
						: m.costs_kind_double_rent_theirs({ owner });
			case 'old_deposit':
				return !home_of || !two
					? m.costs_kind_old_deposit()
					: mine
						? m.costs_kind_old_deposit_mine()
						: m.costs_kind_old_deposit_theirs({ owner });
			default:
				return {
					first_rent: m.costs_kind_first_rent,
					movers: m.costs_kind_movers,
					things: m.costs_kind_things,
					cleaning: m.costs_kind_cleaning,
					deposit: m.costs_kind_deposit
				}[kind]();
		}
	}
	/** In the middle of a sentence; the members' own words stay as they wrote them. */
	const inSentence = (line: CostLine) => {
		const name = nameOfLine(line);
		return line.kind === 'custom' ? name : name[0].toLowerCase() + name.slice(1);
	};

	/** What the line's amount comes from, or what is to be said about it. */
	function noteOf(line: CostLine): string {
		const { kind, row, guess, amount, overlap, paid, unpriced, months } = line;
		if (line.done && row?.paid_amount !== null && row) return paidBy(line);
		if (row && row.amount !== null)
			return guess !== null ? m.costs_note_own({ amount: formatAmount(guess) }) : '';
		if (kind === 'first_rent') return amount === null ? m.costs_note_no_rent() : m.costs_note_ad();
		if (kind === 'deposit') {
			if (amount === null) return m.costs_note_deposit_unknown();
			if (months)
				return months === 1
					? m.costs_note_deposit_one()
					: m.costs_note_deposit_months({ months: months.toLocaleString(language) });
			return m.costs_note_deposit_ad();
		}
		if (kind === 'double_rent') {
			if (!overlap) return m.costs_note_days_unknown();
			const date = nearDate(overlap.ends, data.today, language);
			const days =
				overlap.days === 1
					? m.costs_note_days_one({ date })
					: m.costs_note_days({ days: overlap.days, date });
			return amount === null ? m.costs_note_days_rent({ days }) : days;
		}
		if (kind === 'things') {
			if (amount === null) return m.costs_note_list_none();
			return [
				paid > 0 ? m.costs_note_list_bought({ amount: formatAmount(paid) }) : m.costs_note_list(),
				unpriced > 0 && unpricedText(unpriced)
			]
				.filter(Boolean)
				.join('. ');
		}
		return '';
	}
	const unpricedText = (count: number) =>
		count === 1 ? m.costs_sum_unpriced_one() : m.costs_sum_unpriced({ count });

	/** All that the sum lacks, in one go. */
	const missingText = $derived.by(() => {
		const without = sum.missing.filter(({ amount }) => amount === null).map(inSentence);
		return [
			without.length > 0 && m.costs_sum_missing({ names: list(without) }),
			...sum.missing
				.filter(({ amount }) => amount !== null)
				.map(({ unpriced }) => unpricedText(unpriced))
		]
			.filter(Boolean)
			.join(' ');
	});

	function paidBy({ row, kind }: CostLine): string {
		if (!row) return '';
		if (kind === 'old_deposit') return m.costs_received();
		const friend = row.payer === 'friend';
		const who =
			row.payer === 'both'
				? m.costs_paid_both()
				: row.payer === 'member'
					? row.payer_id === data.userId
						? m.costs_paid_me()
						: m.costs_paid_by({ name: nameOf(row.payer_id) })
					: friend
						? friendName(row)
							? m.costs_paid_by({ name: friendName(row)! })
							: m.costs_paid_friend()
						: two
							? m.costs_paid_nobody()
							: '';
		const now =
			friend && row.repaid_at ? m.costs_repaid() : row.settled_at ? m.costs_settled() : '';
		return [who, now].filter(Boolean).join(', ');
	}

	// ---- What was just done -------------------------------------------------

	let open = $state<Record<string, boolean>>({});
	/** Lines with something typed and not saved: folding them keeps it. */
	let typed = $state<Record<string, boolean>>({});
	beforeNavigate((navigation) => {
		if (!Object.values(typed).some(Boolean)) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.type === 'leave' || !confirm(m.settings_leave_confirm())) navigation.cancel();
	});
	let said = $state('');
	/** What the last settling was about, so that it can be taken back. */
	let settled = $state<{ text: string; ids: string[]; whole: boolean } | null>(null);
	/** The add form starts again after each line. */
	let added = $state(0);
	type Trouble = { line?: string; problem?: CostProblem };
	/** What the last answer said was wrong; from `form` only where there is no script. */
	let trouble = $state<Trouble | null>(untrack(() => form as Trouble | null));
	const problemFor = (line: string) => (trouble?.line === line ? (trouble.problem ?? null) : null);
	/** Scrolls too, when what was answered stands outside the screen. */
	const focus = (id: string) => void tick().then(() => document.getElementById(id)?.focus());

	function done(key: string, what: 'saved' | 'removed', name: string) {
		trouble = null;
		settled = null;
		typed[key] = false;
		if (key === 'new') {
			added += 1;
			open.new = false;
			said = m.costs_added({ name });
			return focus('line-new');
		}
		open[key] = false;
		said = what === 'removed' ? m.costs_removed({ name }) : m.costs_saved({ name });
		focus(what === 'removed' ? 'lines-title' : `line-${key}`);
	}
	function troubled(refusal: Trouble | undefined) {
		trouble = refusal ?? null;
		said = '';
		// Somebody else was there first: show how it is now.
		if (refusal?.problem === 'changed') void fresh(() => {});
	}

	let busy = $state(false);
	let pressed: HTMLElement | null = null;
	/** No answer: the button that was off has lost its focus. */
	const released = () => {
		busy = false;
		void refocus(() => pressed);
	};
	const settling = (text: string, debt: { ids: string[] }, whole: boolean) =>
		kept({
			navigate: false,
			settled: released,
			after: (type, refusal) => {
				if (type !== 'success') {
					settled = null;
					troubled(refusal);
					return focus('owe-error');
				}
				trouble = null;
				said = '';
				settled = { text, ids: debt.ids, whole };
				focus('owe-settled');
			}
		});
	const undoing = (to: string) =>
		kept({
			navigate: false,
			settled: released,
			after: (type, refusal) => {
				if (type !== 'success') {
					troubled(refusal);
					return focus(refusal?.line === 'owe' ? 'owe-error' : `error-${String(refusal?.line)}`);
				}
				settled = null;
				said = m.costs_undone();
				focus(to);
			}
		});
	const friendOf = ({ name }: Balance['friends'][number]) => name ?? m.costs_friend_someone();
	const listing = $derived(data.listing);
	const planUrl = $derived(resolve('/(app)/listings/[id]/move', { id: listing.id }));
</script>

<svelte:head>
	<title>{m.costs_title()} · {listingName(listing)} · {m.app_name()}</title>
</svelte:head>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
<p class="back"><a class="tap" href={planUrl}>← {m.move_title()}</a></p>
<h1>{m.costs_title()}</h1>
<p class="visually-hidden" role="status">{said}</p>

{#snippet item(line: CostLine)}
	{@const name = nameOfLine(line)}
	{@const note = noteOf(line)}
	{@const locked = Boolean(line.row?.settled_at ?? line.row?.repaid_at)}
	<li>
		<details bind:open={() => open[line.key] ?? false, (value) => (open[line.key] = value)}>
			<summary id="line-{line.key}">
				<span class="name">{name}</span>
				{#if line.amount === null}
					<span class="figure none">{m.costs_no_amount()}</span>
				{:else}
					<span class="figure">{formatAmount(line.amount)}</span>
				{/if}
				<span class="note">
					{#if line.row && line.row.paid_amount !== null}
						<span class="stamp good">
							{line.kind === 'old_deposit' ? m.costs_state_back() : m.costs_state_paid()}
						</span>
					{/if}
					{note}
				</span>
			</summary>
			{#if open[line.key] || typed[line.key]}
				<div class="edit">
					{#if locked}
						{@const others = settledWith(data.rows, line.row!)}
						<p>
							{others === 0
								? m.costs_locked()
								: others === 1
									? m.costs_locked_with_one()
									: m.costs_locked_with({ count: others })}
						</p>
						{#if problemFor(line.key)}
							<p class="error" role="alert" id="error-{line.key}" tabindex="-1">
								{problemFor(line.key) === 'changed'
									? m.costs_error_changed()
									: m.costs_error_failed()}
							</p>
						{/if}
						<form
							method="POST"
							action="?/unsettle"
							use:enhance={(input) => {
								busy = true;
								pressed = input.submitter;
								return undoing(`line-${line.key}`)(input);
							}}
						>
							<input type="hidden" name="line" value={line.key} />
							<input type="hidden" name="ids" value={line.row?.id} />
							<input type="hidden" name="whole" value="yes" />
							<button type="submit" class="secondary" disabled={busy}>{m.costs_unlock()}</button>
						</form>
					{:else}
						<CostForm
							{line}
							{name}
							listingId={listing.id}
							moveIn={data.moveIn}
							members={data.members}
							friends={data.friends}
							problem={problemFor(line.key)}
							ondone={(what: 'saved' | 'removed', saved: string) => done(line.key, what, saved)}
							ontyped={() => (typed[line.key] = true)}
							onproblem={troubled}
						/>
					{/if}
				</div>
			{/if}
		</details>
	</li>
{/snippet}

<div class="page">
	<section class="card sum" aria-labelledby="sum-title">
		{#if !known}
			<h2 id="sum-title">{m.costs_sum_none()}</h2>
		{:else}
			<h2 id="sum-title">
				<span class="says">
					{sum.done
						? m.costs_sum_done()
						: sum.missing.length > 0
							? m.costs_sum_least()
							: m.costs_sum_expected()}
				</span>
				<strong class="total">{formatAmount(sum.total)}</strong>
			</h2>
			<ProgressBar done={sum.paid} total={sum.total} />
			<p>
				{sum.paid === 0
					? m.costs_sum_paid_none()
					: sum.paid >= sum.total
						? m.costs_sum_paid_all()
						: m.costs_sum_paid({
								paid: formatAmount(sum.paid),
								left: formatAmount(sum.total - sum.paid)
							})}
				{#if two}
					{(sum.missing.length > 0 ? m.costs_sum_each_least : m.costs_sum_each)({
						amount: formatAmount(Math.round(sum.total / 2))
					})}
				{/if}
			</p>
		{/if}
		{#if sum.missing.length > 0}
			<p>{missingText}</p>
		{/if}
		{#if costs.deposit.amount}
			<p>{m.costs_sum_deposit({ amount: formatAmount(costs.deposit.amount) })}</p>
		{/if}
		{#if sum.back > 0}
			<p>{m.costs_sum_back({ amount: formatAmount(sum.back) })}</p>
		{/if}
	</section>

	{#if balance.between || balance.friends.length > 0 || settled || balance.settled || problemFor('owe')}
		<section class="card" aria-labelledby="owe-title">
			<h2 id="owe-title" tabindex="-1">{m.costs_owe_title()}</h2>
			{#if problemFor('owe')}
				<p class="error" role="alert" id="owe-error" tabindex="-1">
					{problemFor('owe') === 'changed' ? m.costs_error_changed() : m.costs_error_failed()}
				</p>
			{/if}
			{#if settled}
				<div class="undo" id="owe-settled" tabindex="-1">
					<p class="success">{settled.text}</p>
					<form
						method="POST"
						action="?/unsettle"
						use:enhance={(input) => {
							busy = true;
							pressed = input.submitter;
							return undoing('owe-title')(input);
						}}
					>
						<input type="hidden" name="ids" value={settled.ids.join(',')} />
						<input type="hidden" name="whole" value={settled.whole ? 'yes' : 'no'} />
						<button type="submit" class="link tap" disabled={busy}>{m.feed_undo()}</button>
					</form>
				</div>
			{/if}
			{#if balance.between}
				{@const { from, to, amount, ids: between, sum: shared } = balance.between}
				<p class="owes">
					{amount === 0
						? m.costs_owe_even()
						: from === data.userId
							? m.costs_owe_me({ name: nameOf(to), amount: formatAmount(amount) })
							: m.costs_owe_you({ name: nameOf(from), amount: formatAmount(amount) })}
				</p>
				{@const deposit = data.rows.find(
					({ id, kind }) => kind === 'deposit' && between.includes(id)
				)}
				<p class="small">
					{deposit?.paid_amount
						? m.costs_owe_basis_deposit({
								amount: formatAmount(shared),
								deposit: formatAmount(deposit.paid_amount)
							})
						: m.costs_owe_basis({ amount: formatAmount(shared) })}
				</p>
				{#if bought > 0}
					<p class="small">{m.costs_owe_bought({ amount: formatAmount(bought) })}</p>
				{/if}
				{#if balance.nobody > 0}
					<p class="small">
						{balance.nobody === 1
							? m.costs_nobody_one()
							: m.costs_nobody({ count: balance.nobody })}
					</p>
				{/if}
				<p class="small">{m.costs_owe_tap()}</p>
				<form
					method="POST"
					action="?/settle"
					use:enhance={(input) => {
						busy = true;
						pressed = input.submitter;
						return settling(m.costs_owe_settled(), { ids: between }, false)(input);
					}}
				>
					<input type="hidden" name="ids" value={between.join(',')} />
					<input type="hidden" name="sum" value={shared} />
					<button type="submit" class="secondary" disabled={busy}>{m.costs_owe_settle()}</button>
				</form>
			{/if}
			{#each balance.friends as friend (friend.key)}
				<div class="friend">
					<p class="owes">
						{m.costs_friend_owed({ name: friendOf(friend), amount: formatAmount(friend.amount) })}
					</p>
					<form
						method="POST"
						action="?/settle"
						use:enhance={(input) => {
							busy = true;
							pressed = input.submitter;
							return settling(
								m.costs_friend_done({
									name: friendOf(friend),
									amount: formatAmount(friend.amount)
								}),
								friend,
								true
							)(input);
						}}
					>
						<input type="hidden" name="ids" value={friend.ids.join(',')} />
						<input type="hidden" name="sum" value={friend.sum} />
						{#if two}
							<fieldset>
								<legend>{m.costs_friend_who()}</legend>
								{#each data.members as member, i (member.id)}
									<button
										type="submit"
										class="secondary"
										name="by"
										value={member.id}
										disabled={busy}
									>
										{i === 0 ? m.costs_friend_me() : member.name}
									</button>
								{/each}
								<button type="submit" class="secondary" name="by" value="both" disabled={busy}>
									{m.costs_payer_both()}
								</button>
							</fieldset>
						{:else}
							<button type="submit" class="secondary" name="by" value={data.userId} disabled={busy}>
								{m.costs_friend_repaid()}
							</button>
						{/if}
					</form>
				</div>
			{/each}
			{#if balance.settled && !settled}
				<div class="undo last">
					<p>
						{m.costs_even_since({
							date: nearDate(
								todayIn('Europe/Stockholm', new Date(balance.settled.at)),
								data.today,
								language
							)
						})}
					</p>
					<form
						method="POST"
						action="?/unsettle"
						use:enhance={(input) => {
							busy = true;
							pressed = input.submitter;
							return undoing('owe-title')(input);
						}}
					>
						<input type="hidden" name="ids" value={balance.settled.ids.join(',')} />
						<input type="hidden" name="whole" value="no" />
						<button type="submit" class="link tap" disabled={busy}>{m.costs_unlock()}</button>
					</form>
				</div>
			{/if}
		</section>
	{/if}

	<section aria-labelledby="lines-title">
		<h2 id="lines-title" tabindex="-1">{m.costs_lines_title()}</h2>
		<p class="small muted">{m.costs_lines_hint()}</p>
		<ul class="lines">
			{#each costs.lines as line (line.key)}{@render item(line)}{/each}
			<li>
				<details bind:open={() => open.new ?? false, (value) => (open.new = value)}>
					<summary id="line-new" class="add"><span class="name">{m.costs_add()}</span></summary>
					{#key added}
						<div class="edit">
							<CostForm
								line={null}
								name=""
								listingId={listing.id}
								moveIn={data.moveIn}
								members={data.members}
								friends={data.friends}
								problem={problemFor('new')}
								ondone={(what: 'saved' | 'removed', name: string) => done('new', what, name)}
								ontyped={() => (typed.new = true)}
								onproblem={troubled}
							/>
						</div>
					{/key}
				</details>
			</li>
		</ul>
	</section>

	<section aria-labelledby="back-title">
		<h2 id="back-title">{m.costs_back_title()}</h2>
		<p class="small muted">{m.costs_back_hint()}</p>
		<ul class="lines">
			{@render item(costs.deposit)}
			{#each costs.returns as line (line.key)}{@render item(line)}{/each}
			{#if costs.sold}
				<li class="plain">
					<span class="name">{m.costs_sold()}</span>
					<span class="figure">{formatAmount(costs.sold.total)}</span>
					<span class="note">
						<a
							class="tap"
							href="{resolve('/(app)/listings/[id]/move/lists', { id: listing.id })}?list=part"
						>
							{m.costs_sold_note()} →
						</a>
						{costs.sold.missing === 1
							? m.costs_sold_missing_one()
							: costs.sold.missing > 1
								? m.costs_sold_missing({ count: costs.sold.missing })
								: ''}
					</span>
				</li>
			{/if}
		</ul>
	</section>

	<p class="small muted">{two ? m.costs_lead() : m.costs_lead_one()}</p>
</div>

<style>
	h2:focus,
	.undo:focus {
		outline: none;
	}

	.page {
		display: grid;
		gap: 1.5rem;
		min-width: 0;
		max-width: 44rem;
	}

	.page > * {
		min-width: 0;
		margin: 0;
	}

	.card > :last-child {
		margin-bottom: 0;
	}

	.sum h2 {
		display: grid;
		gap: 0.15rem;
		margin-top: 0;
	}

	.sum p {
		margin-block: 0.6rem 0;
	}

	.says {
		font-size: 1rem;
	}

	.total {
		font-family: var(--font-carbon);
		/* Large text on a small phone: the sum stays on one line. */
		font-size: min(2.75rem, 10vw);
		line-height: 1.1;
		letter-spacing: 0;
		text-transform: none;
		color: var(--color-carbon);
		overflow-wrap: anywhere;
	}

	.owes {
		margin-block: 0 0.25rem;
		font-size: 1.2rem;
		font-weight: 700;
	}

	.card .small {
		margin-block: 0 0.5rem;
	}

	.edit .error {
		margin-bottom: 0.75rem;
	}

	.last:not(:first-of-type) {
		margin-top: 1rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	.friend {
		margin-top: 1rem;
		padding-top: 1rem;
		border-top: 1px solid var(--color-border);
	}

	h2 + .friend {
		margin-top: 0;
		padding-top: 0;
		border-top: 0;
	}

	.undo {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 1rem;
	}

	.undo p {
		margin: 0;
	}

	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		margin-bottom: 0.4rem;
		padding: 0;
	}

	.lines {
		container-type: inline-size;
		margin: 0.75rem 0 0;
		padding: 0;
		list-style: none;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	summary,
	.plain {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 0.1rem 0.75rem;
		min-height: 2.75rem;
		padding: 0.75rem 1rem;
	}

	summary {
		grid-template-columns: auto minmax(0, 1fr) auto;
		cursor: pointer;
	}

	.add {
		align-items: center;
	}

	.name {
		font-family: var(--font-label);
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.figure {
		font-family: var(--font-carbon);
		font-size: 1.05rem;
		letter-spacing: 0;
		text-transform: none;
		color: var(--color-carbon);
		white-space: nowrap;
	}

	.note .stamp {
		margin-right: 0.4rem;
	}

	.figure.none {
		font-family: var(--font-body);
		font-size: 0.95rem;
		letter-spacing: 0;
		text-transform: none;
		color: var(--color-muted);
	}

	.note {
		grid-column: 2 / -1;
		font-family: var(--font-body);
		font-size: 0.95rem;
		font-weight: 400;
		letter-spacing: 0;
		text-transform: none;
		color: var(--color-muted);
	}

	.plain .note {
		grid-column: 1 / -1;
	}

	.note:empty {
		display: none;
	}

	.edit {
		padding: 0.25rem 1rem 1.25rem;
	}

	/* Large text on a small phone: the amount goes under the name. */
	@container (max-width: 17rem) {
		.name {
			hyphens: auto;
		}

		.figure {
			white-space: normal;
		}

		summary .figure {
			grid-area: 2 / 2;
		}

		.plain .figure {
			grid-column: 1 / -1;
		}
	}

	@media (hover: hover) {
		summary:hover {
			background: color-mix(in srgb, var(--color-keyline) 6%, transparent);
		}
	}
</style>
