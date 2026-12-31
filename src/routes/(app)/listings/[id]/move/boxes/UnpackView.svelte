<script lang="ts">
	// Unpacking (issue #380, spec 7.19): the closed boxes in the order to open them,
	// room by room. A box that is done keeps its place until the member leaves, so
	// that nothing moves under the thumb; what was done before is folded below.
	import { untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import {
		doneLabel,
		unpackGroups,
		type Done,
		type DoneAs,
		type UnpackGroup
	} from '#lib/moving-day.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { UnpackItem } from './day-item.ts';

	let {
		here,
		boxes,
		folds,
		letterOf,
		stamp,
		ondone
	}: {
		/** The page's own address. */
		here: string;
		boxes: UnpackItem[];
		/** Which rooms the member has opened or folded, kept while a box is open. */
		folds: SvelteMap<string, boolean>;
		letterOf: (room: string | null) => string | null;
		/** When and by whom. */
		stamp: (done: Done) => string;
		/** What became of the box; null opens it again. */
		ondone: (item: UnpackItem, as: DoneAs | null) => void;
	} = $props();

	/** Giving a box away is on its own page: it is seldom, and three buttons crowd a row. */
	const CHOICES = ['unpacked', 'stored'] as const;

	/** Done before the member came here. One that is opened again takes its place in the list. */
	const before = new SvelteSet(untrack(() => boxes.filter((box) => box.done).map((box) => box.id)));
	$effect(() => {
		for (const box of boxes) if (!box.done) before.delete(box.id);
	});
	let earlier = $derived(boxes.filter((box) => box.done && before.has(box.id)));
	let groups = $derived(unpackGroups(boxes.filter((box) => !earlier.includes(box))));
	let left = $derived(boxes.filter((box) => !box.done));
	let notHere = $derived(left.filter((box) => !box.ticks.in));
	/**
	 * Only when the household ticks what comes in: a box that was only unpacked
	 * counts as here from that moment.
	 */
	let worthSaying = $derived(
		notHere.length > 0 && boxes.some(({ ticks, done }) => ticks.in && ticks.in.at !== done?.at)
	);

	/** Once said it stays: a line that comes and goes would move the rows under the thumb. */
	let saysHere = $state(untrack(() => worthSaying));
	$effect(() => {
		if (worthSaying) saysHere = true;
	});

	/** With this few left, folding hides more than it helps. */
	const FEW = 8;
	const keyOf = (group: UnpackGroup<UnpackItem>) =>
		group.first ? 'first' : `room:${group.room ?? ''}`;
	const closed = (group: UnpackGroup<UnpackItem>) => group.boxes.some((box) => !box.done);
	/** The boxes to open first, and the room that is begun, or else the next one. */
	untrack(() => {
		const few = left.length <= FEW;
		const rooms = groups.filter((group) => !group.first && closed(group));
		const begun = (group: UnpackGroup<UnpackItem>) =>
			boxes.some((box) => box.done && box.room === group.room);
		const now = rooms.find(begun) ?? rooms[0];
		for (const group of groups)
			if (!folds.has(keyOf(group))) folds.set(keyOf(group), few || group.first || group === now);
	});

	let digits = $derived(String(Math.max(10, ...boxes.map((box) => box.number))).length);
	/** Given away is said here: it has no button of its own in the row. */
	const marksOf = ({ marks, done }: UnpackItem) =>
		[...(done?.as === 'given' ? [doneLabel.given()] : []), ...marks].join(', ');

	const leftText = ({ boxes, alsoFirst }: UnpackGroup<UnpackItem>) => {
		const count = boxes.filter((box) => !box.done).length;
		if (alsoFirst > 0) return m.boxes_unpack_left_first({ count, first: alsoFirst });
		return count === 0 ? m.boxes_unpack_room_done() : m.boxes_unpack_left({ count });
	};
</script>

<h2 id="unpack-title" tabindex="-1">{m.boxes_unpack_title()}</h2>

{#if boxes.length === 0}
	<p>{m.boxes_unpack_empty()}</p>
{:else}
	<section class="left">
		<p class="count">
			{left.length === 0
				? m.boxes_unpack_all_done()
				: left.length === 1
					? m.boxes_unpack_total_one()
					: m.boxes_unpack_total({ count: left.length })}
		</p>
		{#if saysHere}
			<p>
				{notHere.length === 0
					? m.boxes_unpack_all_here()
					: notHere.length === 1
						? m.boxes_unpack_not_here_one()
						: m.boxes_unpack_not_here({ count: notHere.length })}
			</p>
			<p class="which" class:none={notHere.length === 0}>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
				<a class="tap" href="{here}?day=in&left">{m.boxes_unpack_not_here_link()}</a>
			</p>
		{/if}
	</section>

	{#each groups as group, i (keyOf(group))}
		<details
			class="group"
			data-room
			bind:open={() => folds.get(keyOf(group)) ?? true, (open) => folds.set(keyOf(group), open)}
		>
			<summary>
				<h3 id="unpack-group-{i}">
					{#if group.first}
						{m.boxes_mark_open_first()}
					{:else}
						{#if letterOf(group.room)}<span class="room-letter">{letterOf(group.room)}</span>{/if}
						{group.room ?? m.boxes_no_room()}
					{/if}
				</h3>
				<span class="small">{leftText(group)}</span>
			</summary>
			<ul style:--digits={digits}>
				{#each group.boxes as item (item.id)}
					<li class:done={item.done}>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
						<a id="unpack-box-{item.id}" href="{here}?unpack&box={item.id}">
							<span class="number">
								<span class="visually-hidden">{item.name}</span>
								<span aria-hidden="true">{item.number}</span>
							</span>
							<span class="about">
								{#if group.first}
									<span class="room">{item.room ?? m.boxes_no_room()}</span>
								{/if}
								<span class="held" class:muted={!item.contents}>
									{item.contents || m.boxes_empty_box()}
								</span>
								{#if marksOf(item)}<span class="small">{marksOf(item)}</span>{/if}
							</span>
						</a>
						<div class="choices">
							{#each CHOICES as as (as)}
								<button
									type="button"
									class="secondary"
									id="unpack-{as}-{item.id}"
									aria-pressed={item.done?.as === as}
									aria-label="{doneLabel[as]()}, {item.name}"
									onclick={() => ondone(item, item.done?.as === as ? null : as)}
								>
									{doneLabel[as]()}
								</button>
							{/each}
						</div>
					</li>
				{/each}
			</ul>
		</details>
	{/each}

	{#if earlier.length > 0}
		<details>
			<summary>{m.boxes_unpack_earlier({ count: earlier.length })}</summary>
			<ul style:--digits={digits}>
				{#each earlier as item (item.id)}
					<li>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
						<a id="unpack-box-{item.id}" href="{here}?unpack&box={item.id}">
							<span class="number">
								<span class="visually-hidden">{item.name}</span>
								<span aria-hidden="true">{item.number}</span>
							</span>
							<span class="about">
								<span class="held">{item.contents || (item.room ?? m.boxes_no_room())}</span>
								{#if item.done}
									<span class="small muted">{doneLabel[item.done.as]()} · {stamp(item.done)}</span>
								{/if}
							</span>
						</a>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
{/if}

<style>
	h2,
	h3,
	p {
		margin: 0;
	}

	h2 {
		font-size: 1.2rem;
	}

	h3 {
		font-size: 1rem;
		overflow-wrap: anywhere;
	}

	.left,
	ul {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.left {
		display: grid;
		gap: 0.4rem;
		padding: 0.75rem;
	}

	.none {
		visibility: hidden;
	}

	.count {
		font-family: var(--font-carbon);
		font-size: 1.15rem;
		font-weight: 700;
		color: var(--color-carbon);
	}

	.group summary {
		padding-block: 0.4rem;
	}

	.group summary h3 {
		display: inline;
		margin-right: 0.6rem;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: grid;
		gap: 0.35rem;
		margin: 0;
		padding: 0.6rem 0.75rem;
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	li > a {
		display: flex;
		flex-wrap: wrap;
		align-items: start;
		gap: 0.25rem 0.75rem;
		min-height: 2.75rem;
		color: var(--color-text);
		text-decoration: none;
	}

	@media (hover: hover) {
		li > a:hover .held {
			text-decoration: underline;
			text-underline-offset: 0.15em;
		}
	}

	.number {
		flex: 0 0 calc(var(--digits, 2) * 1.2rem);
		font-family: var(--font-carbon);
		font-size: 1.9rem;
		font-weight: 700;
		line-height: 1.05;
		color: var(--color-carbon);
	}

	.about {
		display: grid;
		flex: 1 1 8rem;
		gap: 0.1rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.room {
		font-weight: 700;
	}

	.held {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.done .held {
		color: var(--color-muted);
	}

	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(8rem, 100%), 1fr));
		gap: 0.5rem;
	}

	.choices button {
		justify-self: stretch;
		min-height: 2.75rem;
	}

	.choices button[aria-pressed='true'] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	/* High contrast mode drops the fill, so the system's own marks the choice. */
	@media (forced-colors: active) {
		.choices button[aria-pressed='true'] {
			forced-color-adjust: none;
			border-color: Highlight;
			background: Highlight;
			color: HighlightText;
		}
	}

	summary {
		min-height: 2.75rem;
		align-content: center;
	}
</style>
