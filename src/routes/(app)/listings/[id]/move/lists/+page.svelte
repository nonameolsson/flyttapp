<script lang="ts">
	import { onMount, tick as afterUpdate, untrack } from 'svelte';
	import { browser } from '$app/env';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { listingName } from '#lib/listings/labels.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import {
		groupItems,
		isList,
		keptListsKey,
		leftToBuy,
		listCounts,
		LISTS,
		MAX_ITEMS,
		MAX_NAME,
		nameProblem,
		soldFor,
		type ItemDetails,
		type ItemGroup,
		type ListName,
		type MoveItem,
		type Sum
	} from '#lib/move-lists.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { Removal } from '#lib/viewing/removal.svelte.ts';
	import UndoSlip from '#lib/viewing/UndoSlip.svelte';
	import ItemRow from './ItemRow.svelte';
	import { ListSync } from './list-sync.svelte.ts';
	import { kronor, needed, suggestions } from './words.ts';
	import type { PageProps } from './$types';

	/**
	 * What to buy, and what to sell, give away or throw out, for a move (issue
	 * #394, spec 7.19). Both members see the same lists, and everything works
	 * without reception while the page is open.
	 */
	let { data }: PageProps = $props();

	const listingId = untrack(() => data.listing.id);
	const here = resolve('/(app)/listings/[id]/move/lists', { id: listingId });
	const sync = untrack(
		() =>
			new ListSync({
				url: here,
				key: keptListsKey(data.userId, listingId),
				items: data.items,
				me: data.userId
			})
	);
	onMount(() => sync.start());

	/** Flytten is about this home, and holds its plan. */
	const inTab = $derived((browser ? unread.move : data.move)?.id === listingId);

	/** The signed-in member first. */
	const members = $derived(
		[...data.members].sort((a, b) => Number(b.id === data.userId) - Number(a.id === data.userId))
	);

	const asked = untrack(() => page.url.searchParams.get('list'));
	let list = $state<ListName>(isList(asked) ? asked : 'buy');
	let adding = $state('');
	let addError = $state<string | null>(null);
	let openId = $state<string | null>(null);
	/** Just sold: it keeps its place while the page asks what it went for. */
	let soldId = $state<string | null>(null);
	/** What was just done, for a screen reader. */
	let announced = $state('');

	const removal = new Removal<MoveItem>((item) => sync.remove(item.id));
	const ticked = new Removal<MoveItem>(() => {});

	const items = $derived(sync.shown.filter(({ id }) => id !== removal.what?.id));
	const counts = $derived(listCounts(items));
	const groups = $derived(groupItems(items, list, soldId));
	const empty = $derived(!items.some((item) => item.list === list));
	const timed = $derived(groups.some(({ key }) => key !== 'open' && key !== 'done'));
	const sum = $derived(list === 'buy' ? leftToBuy(items) : soldFor(items));
	const unused = $derived(
		suggestions
			.map((name) => name())
			.filter(
				(name) =>
					!items.some(
						(item) => item.list === 'buy' && item.name.toLowerCase() === name.toLowerCase()
					)
			)
	);

	const listLabel = { buy: m.lists_buy, part: m.lists_part };

	function groupLabel({ key }: ItemGroup): string | null {
		if (key === 'done') return m.lists_group_done();
		if (key === 'open') return timed ? m.lists_group_open() : null;
		return needed[key]();
	}

	function sumText({ total, missing }: Sum): string {
		const amount = kronor(total);
		return [
			total > 0 && (list === 'buy' ? m.lists_sum_buy({ amount }) : m.lists_sum_sold({ amount })),
			total > 0 &&
				missing > 0 &&
				(missing === 1 ? m.lists_sum_missing_one() : m.lists_sum_missing({ count: missing }))
		]
			.filter(Boolean)
			.join(' ');
	}

	function show(next: ListName) {
		if (next === list) return;
		list = next;
		openId = soldId = null;
		addError = null;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here`
		void replaceState(next === 'buy' ? here : `${here}?list=${next}`, page.state);
	}

	function add(name: string): boolean {
		// What can still be brought back takes a place too.
		if (items.length >= MAX_ITEMS - 1) removal.settle();
		if (items.length >= MAX_ITEMS) {
			addError = m.lists_full({ max: MAX_ITEMS });
			return false;
		}
		sync.add(list, name);
		addError = null;
		announced = m.lists_added({ name: name.trim() });
		return true;
	}

	/** The field keeps the focus, so several things can be written in a row. */
	function submitAdd(event: SubmitEvent) {
		event.preventDefault();
		const problem = nameProblem(adding);
		if (problem)
			addError =
				problem === 'personnummer'
					? m.move_error_personnummer()
					: adding.trim()
						? m.lists_name_long({ max: MAX_NAME })
						: m.lists_name_missing();
		else if (add(adding)) adding = '';
		document.getElementById('add-item')?.focus({ preventScroll: true });
	}

	/** On to the thing that takes its place, or the one before, or the field. */
	function nextAfter(id: string): string {
		const order = groups.filter(({ key }) => key !== 'done').flatMap((group) => group.items);
		const at = order.findIndex((item) => item.id === id);
		const next = order[at + 1] ?? order[at - 1];
		return next ? `tick-${next.id}` : 'add-item';
	}

	/** When a row last moved: the second half of a double tap must not tick the next one. */
	let movedAt = 0;
	function tick(item: MoveItem) {
		if (performance.now() - movedAt < 400) return;
		movedAt = performance.now();
		removal.settle();
		const on = !item.done_at;
		const asks = on && item.list === 'part' && item.how === 'sell';
		const next = nextAfter(item.id);
		sync.tick(item, on);
		soldId = asks ? item.id : soldId === item.id ? null : soldId;
		if (!on) {
			ticked.take();
			announced = m.lists_unticked({ name: item.name });
			void refocus(() => document.getElementById(`tick-${item.id}`));
			return;
		}
		if (openId === item.id) openId = null;
		ticked.start(item);
		announced = m.lists_ticked({ name: item.name });
		// The thing stays where it is, and the question about it takes over.
		if (asks) void afterUpdate().then(() => document.getElementById(`sold-${item.id}`)?.focus());
		else void refocus(() => document.getElementById(next));
	}

	function undoTick() {
		const item = ticked.take();
		const now = item && items.find(({ id }) => id === item.id);
		if (!now) return;
		if (now.done_at) sync.tick(now, false);
		if (soldId === now.id) soldId = null;
		announced = m.lists_unticked({ name: now.name });
		void refocus(() => document.getElementById(`tick-${now.id}`));
	}

	function remove(item: MoveItem) {
		const next = nextAfter(item.id);
		ticked.take();
		openId = null;
		if (soldId === item.id) soldId = null;
		removal.start(item);
		announced = m.lists_removed({ name: item.name });
		void refocus(() => document.getElementById(next));
	}

	function undoRemove() {
		const item = removal.take();
		if (!item) return;
		announced = m.lists_back({ name: item.name });
		void refocus(() => document.getElementById(`open-${item.id}`));
	}

	function toggle(item: MoveItem) {
		const opening = openId !== item.id;
		openId = opening ? item.id : null;
		if (!opening) void refocus(() => document.getElementById(`open-${item.id}`));
	}

	function answered(item: MoveItem) {
		const next = nextAfter(item.id);
		soldId = null;
		void refocus(() => document.getElementById(next));
	}
</script>

<svelte:head>
	<title>{m.lists_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<a
		class="tap"
		href={inTab ? resolve('/(app)/move') : resolve('/(app)/listings/[id]/move', { id: listingId })}
	>
		← {inTab ? m.nav_move() : m.move_title()}
	</a>
</p>
<h1>{m.lists_title()}</h1>

<p class="visually-hidden" role="status">{announced}</p>

<div class="feed-views views" role="group" aria-label={m.lists_choose()} {@attach travellingMark}>
	{#each LISTS as name (name)}
		<button type="button" aria-pressed={list === name} onclick={() => show(name)}>
			{listLabel[name]()}
			{#if counts[name] > 0}
				<span class="view-count" aria-hidden="true">{counts[name]}</span>
				<span class="visually-hidden">{m.lists_left({ count: counts[name] })}</span>
			{/if}
		</button>
	{/each}
</div>

{#if sync.gone}
	<p class="warning" role="status">
		{m.lists_gone({ name: sync.gone })}
		<button type="button" class="link tap" onclick={() => (sync.gone = null)}>
			{m.feed_notice_close()}
		</button>
	</p>
{/if}
{#if sync.full}
	<p class="warning" role="alert">{m.lists_full({ max: MAX_ITEMS })}</p>
{:else if sync.failed && sync.count > 0}
	<p class="warning" role="status">
		{m.lists_waiting()}
		<button type="button" class="link tap" onclick={sync.send}>{m.viewing_retry()}</button>
	</p>
{/if}

<form class="add" onsubmit={submitAdd} novalidate>
	<label for="add-item">{list === 'buy' ? m.lists_add_buy() : m.lists_add_part()}</label>
	<div class="add-row">
		<input
			id="add-item"
			type="text"
			autocomplete="off"
			enterkeyhint="done"
			bind:value={adding}
			aria-invalid={addError ? 'true' : undefined}
			aria-describedby={addError ? 'add-error' : undefined}
		/>
		<button type="submit">{m.lists_add()}</button>
	</div>
	{#if addError}<p class="field-error" role="alert" id="add-error">{addError}</p>{/if}
</form>

{#if empty}
	<p class="muted">{list === 'buy' ? m.lists_empty_buy() : m.lists_empty_part()}</p>
{/if}

{#if sum && sumText(sum)}<p class="sum">{sumText(sum)}</p>{/if}

{#each groups as group (`${list}-${group.key}`)}
	{@const label = groupLabel(group)}
	<section class="card group" aria-label={label ?? listLabel[list]()}>
		{#if label}<h2>{label} <span class="count">{group.items.length}</span></h2>{/if}
		<ul>
			{#each group.items as item (item.id)}
				<ItemRow
					{item}
					{members}
					me={data.userId}
					open={openId === item.id}
					asked={soldId === item.id}
					ontick={() => tick(item)}
					onopen={() => toggle(item)}
					onchange={(fields: ItemDetails & { name?: string }) => sync.set(item, fields)}
					onremove={() => remove(item)}
					onanswered={() => answered(item)}
				/>
			{/each}
		</ul>
	</section>
{/each}

{#if list === 'buy' && unused.length > 0}
	<details class="suggestions" open={untrack(() => empty)}>
		<summary>{m.lists_suggestions()}</summary>
		<div class="chips">
			{#each unused as name (name)}
				<button
					type="button"
					class="chip"
					aria-label={m.lists_suggestion_add({ name })}
					onclick={() => {
						const next = unused[unused.indexOf(name) + 1] ?? unused[unused.indexOf(name) - 1];
						if (add(name))
							void refocus(
								() =>
									document.querySelector<HTMLElement>(`[data-suggestion="${CSS.escape(next)}"]`) ??
									document.getElementById('add-item')
							);
					}}
					data-suggestion={name}
				>
					+ {name}
				</button>
			{/each}
		</div>
	</details>
{/if}

{#if removal.what}
	<UndoSlip
		{removal}
		text={(item: MoveItem) => m.lists_removed({ name: item.name })}
		onundo={undoRemove}
		said
	/>
{:else}
	<UndoSlip
		removal={ticked}
		text={(item: MoveItem) => m.lists_ticked({ name: item.name })}
		onundo={undoTick}
		said
	/>
{/if}

<style>
	.views {
		margin-bottom: 0.9rem;
	}

	.add {
		display: grid;
		gap: 0.3rem;
		max-width: 36rem;
		margin: 0 0 0.9rem;
	}

	.add label {
		font-weight: 700;
	}

	.add-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.add-row input {
		flex: 1 1 10rem;
		min-width: 0;
	}

	.add p {
		margin: 0;
	}

	.sum {
		margin: 0 0 0.75rem;
	}

	.group h2 {
		margin-top: 0;
	}

	.count {
		font-family: var(--font-carbon);
		color: var(--color-carbon);
	}

	.group ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.suggestions summary {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding-top: 0.25rem;
	}
</style>
