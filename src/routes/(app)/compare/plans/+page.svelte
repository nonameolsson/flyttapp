<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import {
		areaText,
		commonFrame,
		floorSum,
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
			.map(({ id, name, plans }) => {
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
				return {
					id,
					name,
					total: plans.length,
					drawings,
					left,
					scaled,
					/** What the table says while there are no sizes. */
					without: drawings.some(({ likely }) => likely)
						? m.floor_plan_loading()
						: m.compare_plans_unknown(),
					lack: shown[0] ? lackOf(shown[0]) : null,
					sum: floorSum(scaled, data.furniture)
				};
			})
	);
	const known = $derived(homes.filter(({ scaled }) => scaled.length > 0));
	const frame = $derived.by(() => {
		const all = homes.flatMap(({ drawings }) =>
			drawings.flatMap(({ scaled, likely }) => scaled ?? likely ?? [])
		);
		return all.length > 0 ? commonFrame(all) : null;
	});
	/** What the sentence above the drawings says; one that is still on its way lacks nothing. */
	const scaleText = $derived.by(() => {
		if (homes.some(({ lack }) => lack !== null)) return m.compare_plans_not_same_scale();
		const isGone = homes.some(({ drawings }) =>
			drawings.some(({ scaled, isFailed }) => isFailed && !scaled)
		);
		return isGone ? m.compare_plans_missing() : m.compare_plans_same_scale();
	});
	const rows = $derived(roomRows(homes.map(({ scaled }) => scaled)));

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

<p>{scaleText}</p>

<!-- `fit-page` lets the page use the whole width on a computer (src/app.css). -->
<div class="homes fit-page">
	{#each homes as { id, name, total, drawings, left, lack } (id)}
		<section aria-labelledby="home-{id}">
			<h2 id="home-{id}">
				<a href={resolve('/(app)/listings/[id]', { id })}>{name}</a>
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
				{#if !lack}
					<p class="move">
						<a
							class="tap"
							href={toFurniture(id, plan)}
							aria-label="{m.compare_plans_move()}, {title}"
						>
							{m.compare_plans_move()}
						</a>
					</p>
				{/if}
			{/each}
			{#if left.length > 0}
				<p class="muted small">
					{m.compare_plans_left({ name })}
					<a class="tap" href={toFurniture(id, left[0])}>{m.compare_plans_tilted_open()}</a>
				</p>
			{/if}
		</section>
	{/each}
</div>

{#snippet cell(value: PlanCell, without: string | null)}
	{#if without}
		<span class="muted words">{without}</span>
	{:else if value === null}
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

{#if known.length > 0}
	<h2>{m.compare_plans_rooms()}</h2>
	<p class="muted small how">{m.compare_plans_how()}</p>
	<div class="table card" role="table" aria-label={m.compare_plans_rooms()}>
		<div class="line head" role="row">
			<span class="label" role="cell"></span>
			{#each homes as { id, name } (id)}
				<span class="cell" role="columnheader">{name}</span>
			{/each}
		</div>
		{#each rows as { key, label, cells } (key)}
			<div class="line" role="row">
				<span class="label box-label" role="rowheader">{label}</span>
				{#each homes as { id, scaled, without }, i (id)}
					<span class="cell" role="cell">
						{@render cell(cells[i], scaled.length > 0 ? null : without)}
					</span>
				{/each}
			</div>
		{/each}
		<div class="line sum" role="row">
			<span class="label box-label" role="rowheader">{m.compare_plans_floor()}</span>
			{#each homes as { id, sum, without } (id)}
				<span class="cell" role="cell">
					{#if sum.floor === null}
						<span class="muted words">{without}</span>
					{:else}
						{areaText(sum.floor)}
					{/if}
				</span>
			{/each}
		</div>
		{#if data.furniture.length > 0}
			<div class="line" role="row">
				<span class="label box-label" role="rowheader">{m.compare_plans_free()}</span>
				{#each homes as { id, sum, without } (id)}
					<span class="cell" role="cell">
						{#if sum.floor === null}
							<span class="muted words">{without}</span>
						{:else if sum.free === null}
							<span class="muted words">{m.compare_plans_unfurnished()}</span>
						{:else}
							{areaText(sum.free)}
						{/if}
					</span>
				{/each}
			</div>
			<div class="line" role="row">
				<span class="label box-label" role="rowheader">{m.compare_plans_unplaced()}</span>
				{#each homes as { id, sum, without } (id)}
					<span class="cell" role="cell">
						<span class="words" class:muted={!sum.furnished || sum.unplaced.length === 0}>
							{#if sum.floor === null}
								{without}
							{:else if !sum.furnished}
								{m.compare_plans_unfurnished()}
							{:else}
								{sum.unplaced.length > 0 ? list(sum.unplaced) : m.compare_plans_unplaced_none()}
							{/if}
						</span>
					</span>
				{/each}
			</div>
		{/if}
	</div>
	<p class="muted small how">
		{#if data.furniture.length > 0}
			{m.compare_plans_free_how()}
		{:else}
			{m.compare_plans_no_furniture()}
			<a class="tap" href={resolve('/(app)/us/furniture')}>{m.compare_plans_add_furniture()}</a>
		{/if}
	</p>
{/if}

<style>
	.back {
		margin: 0 0 0.5rem;
	}

	nav p,
	nav ul {
		margin: 0;
	}

	nav ul {
		padding: 0;
		list-style: none;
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
		margin: 0.25rem 0 0;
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

	.sum {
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

	@media (min-width: 40rem) {
		.line {
			grid-template-columns: 11rem repeat(2, minmax(0, 1fr));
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
</style>
