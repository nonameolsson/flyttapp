<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import {
		areaText,
		commonFrame,
		floorSum,
		isLargerThanAd,
		lackOf,
		PAIR_PARAM,
		pairsOf,
		pairToShow,
		plansToShow,
		roomRows,
		scaledPlan,
		type HomeToCompare,
		type PlanCell,
		type PlanToCompare
	} from '#lib/listings/compare-plans.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';
	import PlanDrawing from './PlanDrawing.svelte';
	import PlansLarge from './PlansLarge.svelte';

	/**
	 * Two homes' floor plans at the same scale with the household's furniture, and their rooms
	 * beside each other (issue #345, spec 7.3, 7.21). It only shows: pieces are moved on each
	 * home's own furniture page.
	 */
	let { data }: PageProps = $props();

	const nameOf = (id: string) => data.homes.find((home) => home.id === id)?.name ?? '';
	const pairs = $derived(pairsOf(data.homes.map(({ id }) => id)));
	const pair = $derived(pairToShow(page.url.searchParams.get(PAIR_PARAM), data.homes) ?? []);

	/** The drawings' shapes as the browser sees them, which count before what was saved. */
	let ratios = $state<Record<string, number>>({});
	/** Drawings that did not load. */
	let failed = $state<Record<string, boolean>>({});
	/** Between a page that stands and one that lies: only for the place of a drawing on its way. */
	const LIKELY_RATIO = 1;
	const drawingName = (name: string, { drawing }: PlanToCompare, total: number) =>
		`${name}, ${m.floor_plan_n({ n: drawing, total })}`;
	const keyOf = (home: string, plan: PlanToCompare) => `${home} ${plan.url}`;

	const homes = $derived(
		pair
			.flatMap((id): HomeToCompare[] => data.homes.filter((home) => home.id === id))
			.map(({ id, name, size, plans }) => {
				const { shown, left } = plansToShow(plans);
				const drawings = shown.map((plan) => {
					const ratio = ratios[keyOf(id, plan)] ?? plan.ratio;
					const isFailed = failed[keyOf(id, plan)] ?? false;
					return {
						plan,
						title: shown.length > 1 ? drawingName(name, plan, plans.length) : name,
						scaled: scaledPlan(plan, ratio, data.furniture),
						likely: ratio || isFailed ? null : scaledPlan(plan, LIKELY_RATIO, data.furniture),
						isFailed
					};
				});
				const scaled = drawings.flatMap(({ scaled }) => scaled ?? []);
				const sum = floorSum(scaled, data.furniture);
				return {
					id,
					name,
					size,
					tooLarge: isLargerThanAd(sum.floor, size),
					total: plans.length,
					drawings,
					left,
					scaled,
					isWaiting: drawings.some(({ likely }) => likely),
					lack: shown[0] ? lackOf(shown[0]) : null,
					sum
				};
			})
	);
	/** The table has the homes with sizes, and those whose sizes are on their way. */
	const inTable = $derived(homes.filter(({ scaled, isWaiting }) => isWaiting || scaled.length > 0));
	const notInTable = $derived(homes.filter((home) => !inTable.includes(home)));
	const large = $derived(
		homes.flatMap(({ id, drawings }) =>
			drawings.flatMap(({ plan, title, scaled }) =>
				scaled ? [{ key: keyOf(id, plan), home: id, title, plan, scaled }] : []
			)
		)
	);
	let larger = $state<{ open: (key: string) => Promise<void> }>();
	const frame = $derived.by(() => {
		const all = homes.flatMap(({ drawings }) =>
			drawings.flatMap(({ scaled, likely }) => scaled ?? likely ?? [])
		);
		return all.length > 0 ? commonFrame(all) : null;
	});
	type HomeInTable = (typeof homes)[number];
	/** What the sentence above the drawings says; one that is still on its way lacks nothing. */
	const scaleText = $derived.by(() => {
		if (homes.some(({ lack }) => lack !== null)) return m.compare_plans_not_same_scale();
		const isGone = homes.some(({ drawings }) =>
			drawings.some(({ scaled, isFailed }) => isFailed && !scaled)
		);
		if (isGone) return m.compare_plans_missing();
		return homes.some(({ drawings }) => drawings.some(({ plan }) => plan.guessed))
			? m.compare_plans_guessed_scale()
			: m.compare_plans_same_scale();
	});
	const rows = $derived(roomRows(inTable.map(({ scaled }) => scaled)));

	const list = (names: string[]) => new Intl.ListFormat(getLocale()).format(names);
	const toFurniture = (id: string, plan: PlanToCompare | undefined) =>
		`${resolve('/(app)/listings/[id]/furniture', { id })}${plan && plan.drawing > 1 ? `?plan=${plan.drawing}` : ''}`;
	const toPair = (ids: string[]) =>
		`${resolve('/(app)/compare/plans')}?ids=${data.ids}&${PAIR_PARAM}=${ids.join(',')}`;

	const lacking = {
		scale: { says: m.compare_plans_no_scale, does: m.compare_plans_set_scale },
		rooms: { says: m.compare_plans_no_rooms, does: m.compare_plans_set_rooms },
		tilted: { says: m.compare_plans_tilted, does: m.compare_plans_tilted_open }
	};
</script>

<svelte:head>
	<title>{m.compare_plans_title()} · {m.app_name()}</title>
</svelte:head>

<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in toFurniture() and toPair() -->
<p class="back">
	<a class="tap" href="{resolve('/(app)/compare')}?ids={data.ids}">← {m.compare_title()}</a>
</p>
<h1>{m.compare_plans_title()}</h1>

{#if pairs.length > 1}
	<nav aria-labelledby="which-two">
		<p class="box-label" id="which-two">{m.compare_plans_which()}</p>
		<ul>
			{#each pairs as ids (ids.join())}
				<li>
					<a
						class="tap"
						href={toPair(ids)}
						aria-current={ids.join() === pair.join() ? 'true' : undefined}
						data-sveltekit-replacestate
						data-sveltekit-reset="false"
					>
						{m.compare_plans_pair({ a: nameOf(ids[0]), b: nameOf(ids[1]) })}
					</a>
				</li>
			{/each}
		</ul>
	</nav>
{/if}
{#if data.without.length > 0}
	<p>{m.compare_plans_without({ names: list(data.without) })}</p>
{/if}

<!-- Always there, so that a screen reader is told when the sentence changes. -->
<p role="status">{scaleText}</p>
{#if data.furniture.length === 0}
	<p>
		{m.compare_plans_no_furniture()}
		<a class="tap" href={resolve('/(app)/us/furniture')}>{m.compare_plans_add_furniture()}</a>
	</p>
{/if}

<!-- `fit-page` lets the page use the whole width on a computer (src/app.css). -->
<div class="homes fit-page">
	{#each homes as { id, name, size, tooLarge, total, drawings, left, lack, sum } (id)}
		<section aria-labelledby="home-{id}">
			<h2 id="home-{id}">
				<a class="tap" href={resolve('/(app)/listings/[id]', { id })}>{name}</a>
			</h2>
			{#if lack}
				<p class="lacks">
					{lacking[lack].says({ name })}
					<a class="tap" href={toFurniture(id, drawings[0]?.plan)}>{lacking[lack].does()}</a>
				</p>
			{/if}
			{#each drawings as { plan, title, scaled, likely } (plan.url)}
				{#if drawings.length > 1}
					<p class="which small">
						{m.floor_plan_n({ n: plan.drawing, total })}
					</p>
				{/if}
				<PlanDrawing
					home={id}
					name={m.compare_plans_drawing_of({ name: title })}
					{plan}
					{scaled}
					{likely}
					{frame}
					onratio={(ratio: number) => {
						ratios[keyOf(id, plan)] = ratio;
					}}
					onfailed={(isFailed: boolean) => {
						failed[keyOf(id, plan)] = isFailed;
					}}
				/>
				{#if !lack && plan.guessed}
					<p class="guessed small">
						{m.compare_plans_guessed()}
						{#if !tooLarge}
							<a
								class="tap"
								href={toFurniture(id, plan)}
								aria-label="{m.compare_plans_check()}, {title}"
							>
								{m.compare_plans_check()}
							</a>
						{/if}
					</p>
				{/if}
				{#if !lack}
					<p class="move">
						{#if data.furniture.length > 0}
							{@const does = sum.furnished ? m.compare_plans_move() : m.compare_plans_place()}
							<a class="tap" href={toFurniture(id, plan)} aria-label="{does}, {title}">{does}</a>
						{/if}
						{#if scaled}
							<button
								type="button"
								class="link tap"
								aria-label="{m.fit_larger()}, {title}"
								onclick={() => larger?.open(keyOf(id, plan))}
							>
								{m.fit_larger()}
							</button>
						{/if}
					</p>
				{/if}
			{/each}
			<!-- Under the drawing, so that two beside each other start at the same height. -->
			{#if tooLarge && sum.floor !== null && size !== null}
				<p class="guessed">
					{m.compare_plans_larger({
						floor: areaText(sum.floor),
						size: m.listing_size({ size: size.toLocaleString(getLocale()) })
					})}
					<a
						class="tap"
						href={toFurniture(id, drawings[0]?.plan)}
						aria-label="{m.compare_plans_check()}, {name}"
					>
						{m.compare_plans_check()}
					</a>
				</p>
			{/if}
			{#if left.length > 0}
				<p class="muted small">
					{m.compare_plans_left({ name, count: left.length })}
					{#each left as plan (plan.url)}
						<a class="tap other" href={toFurniture(id, plan)}>
							{left.length > 1
								? m.floor_plan_n({ n: plan.drawing, total })
								: m.compare_plans_tilted_open()}
						</a>
					{/each}
				</p>
			{/if}
		</section>
	{/each}
</div>

{#if frame && large.length > 0}
	<PlansLarge bind:this={larger} drawings={large} {frame} />
{/if}

{#snippet cell(value: PlanCell)}
	{#if value === null}
		<span class="muted words">{m.compare_plans_none()}</span>
	{:else if 'within' in value}
		<span class="words">{m.compare_plans_within({ room: value.within })}</span>
	{:else}
		{#if value.name}<span class="words">{value.name}</span>{/if}
		<span>{value.size}</span>
		<span>{areaText(value.area)}</span>
		{#if value.pieces.length > 0}
			<span class="words muted">{m.compare_plans_pieces({ pieces: list(value.pieces) })}</span>
		{/if}
	{/if}
{/snippet}

{#snippet line(label: string, of: Snippet<[HomeInTable]>, needsSizes = true)}
	<div class="line" role="row">
		<span class="label box-label" role="rowheader">{label}</span>
		{#each inTable as home (home.id)}
			<span class="cell" role="cell">
				{#if needsSizes && home.scaled.length === 0}
					<span class="muted words">{m.floor_plan_loading()}</span>
				{:else}
					{@render of(home)}
				{/if}
			</span>
		{/each}
	</div>
{/snippet}

{#snippet adSize({ size }: HomeInTable)}
	{#if size === null}
		<span class="muted words">{m.compare_plans_no_size()}</span>
	{:else}
		{m.listing_size({ size: size.toLocaleString(getLocale()) })}
	{/if}
{/snippet}
{#snippet floor({ sum }: HomeInTable)}{areaText(sum.floor ?? 0)}{/snippet}
{#snippet free({ sum }: HomeInTable)}{areaText(sum.free ?? 0)}{/snippet}
{#snippet unplaced({ id, name, sum, drawings }: HomeInTable)}
	{#if sum.unplaced.length === 0}
		<span class="muted words">{m.compare_plans_unplaced_none()}</span>
	{:else}
		{@const names = sum.furnished ? list(sum.unplaced) : m.compare_plans_unfurnished()}
		<a class="words tap" href={toFurniture(id, drawings[0]?.plan)} aria-label="{names}, {name}">
			{names}
		</a>
	{/if}
{/snippet}

{#if inTable.length > 0}
	<h2>{m.compare_plans_rooms()}</h2>
	{#if notInTable.length > 0}
		<p class="how">
			{m.compare_plans_not_in_table({ names: list(notInTable.map(({ name }) => name)) })}
		</p>
	{/if}
	<div
		class="table card"
		class:one={inTable.length === 1}
		role="table"
		aria-label={m.compare_plans_rooms()}
	>
		<div class="line head" role="row">
			<span class="label" role="cell"></span>
			{#each inTable as { id, name } (id)}
				<span class="cell" role="columnheader">{name}</span>
			{/each}
		</div>
		<!-- The answers first, and then the rooms that they come from. -->
		{@render line(m.compare_plans_ad_size(), adSize, false)}
		{@render line(m.compare_plans_floor(), floor)}
		{#if data.furniture.length > 0}
			{@render line(m.compare_plans_free(), free)}
			{@render line(m.compare_plans_unplaced(), unplaced)}
		{/if}
		<div class="rooms" role="rowgroup">
			{#each rows as { key, label, cells } (key)}
				{#snippet room(home: HomeInTable)}{@render cell(cells[inTable.indexOf(home)])}{/snippet}
				{@render line(label, room)}
			{/each}
		</div>
	</div>
	{#if data.furniture.length > 0}
		<p class="muted small how">{m.compare_plans_free_how()}</p>
	{/if}
	<p class="muted small how">{m.compare_plans_how()}</p>
{/if}

<style>
	.back {
		margin: 0 0 0.5rem;
	}

	nav p,
	nav ul {
		margin: 0;
	}

	nav li {
		margin: 0;
	}

	nav ul {
		padding: 0;
		list-style: none;
	}

	/* .tap would let the links' areas lie over each other. */
	nav a.tap {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		margin-block: 0;
		padding-block: 0;
	}

	nav a[aria-current] {
		color: var(--color-text);
		font-weight: 700;
		text-decoration-color: var(--color-light);
		text-decoration-thickness: 3px;
	}

	.homes {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.5rem;
		margin-bottom: 1.5rem;
	}

	.which {
		margin: 0 0 0.25rem;
		font-weight: 700;
	}

	.move + .which {
		margin-top: 1rem;
	}

	h1,
	h2,
	.lacks {
		overflow-wrap: anywhere;
	}

	section h2 {
		margin: 0 0 0.5rem;
	}

	.lacks {
		margin: 0 0 0.5rem;
	}

	.move {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.5rem;
		margin: 0.25rem 0 0;
	}

	.guessed {
		margin: 0.5rem 0;
	}

	.other + .other {
		margin-left: 1rem;
	}

	.how {
		margin: 0 0 0.5rem;
		max-width: 65ch;
	}

	/* clip, not hidden: hidden would stop the names from sticking. */
	.table {
		max-width: 44.5rem;
		padding: 0;
		margin-bottom: 0.5rem;
		overflow: clip;
	}

	/* Phone: each row's label sits above its values, as on the page it is opened from. */
	.line {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		border-top: 1px solid var(--color-border);
	}

	.head {
		position: sticky;
		top: var(--app-tabs-height);
		z-index: 1;
		border-top: none;
		border-bottom: 1px solid var(--color-keyline);
		background: var(--color-surface);
		font-weight: 700;
		line-height: 1.25;
	}

	.head + .line {
		border-top: none;
	}

	.rooms {
		border-top: 1px solid var(--color-keyline);
	}

	.label {
		grid-column: 1 / -1;
		padding: 0.5rem 0.6rem 0;
	}

	.head .label {
		display: none;
	}

	.cell {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
		padding: 0.25rem 0.6rem 0.5rem;
		overflow-wrap: anywhere;
		hyphens: auto;
		font-family: var(--font-carbon);
	}

	.head .cell {
		padding-block: 0.5rem;
		font-family: var(--font-body);
	}

	.cell + .cell {
		border-left: 1px dashed var(--color-border);
	}

	.words {
		font-family: var(--font-body);
		font-size: 0.875rem;
	}

	/* Beside each other only where that does not make them smaller than under each other: on a
	   computer, and on a phone held sideways, where the height is what limits them. */
	@media (min-width: 64rem), (min-width: 40rem) and (max-height: 28rem) {
		.homes {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.one .line {
		grid-template-columns: minmax(0, 1fr);
	}

	@media (min-width: 40rem) {
		.line {
			grid-template-columns: 11rem repeat(2, minmax(0, 1fr));
		}

		.one .line {
			grid-template-columns: 11rem minmax(0, 1fr);
		}

		.label,
		.head .label {
			display: block;
			grid-column: auto;
			padding: 0.6rem;
		}

		.cell {
			padding: 0.6rem;
			border-left: 1px dashed var(--color-border);
		}
	}

	/* Each home's column stands under its drawing. */
	@media (min-width: 64rem), (min-width: 40rem) and (max-height: 28rem) {
		.table:not(.one) {
			max-width: none;
		}

		.table:not(.one) .line {
			grid-template-columns: 11rem calc(50% + 0.75rem - 11rem) minmax(0, 1fr);
		}
	}
</style>
