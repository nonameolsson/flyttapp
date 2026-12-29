<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import {
		drawingWidthCm,
		firstPlace,
		LINE_CM,
		lengthInCm,
		lineShare,
		MIN_LINE,
		turned,
		type Place,
		type Point
	} from '#lib/furniture.ts';
	import { reloadPage } from '#lib/instant/instant.ts';
	import { confirmed, kept, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import FurnitureForm from './FurnitureForm.svelte';
	import { PlaceSync } from './place-sync.svelte.ts';
	import PlanBoard from './PlanBoard.svelte';
	import type { PageProps } from './$types';

	/** One floor plan with its scale and furniture; a new instance per plan. */
	let { data, form, plan }: Pick<PageProps, 'data' | 'form'> & { plan: string } = $props();

	const metres = (cm: number) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: 1 });

	let ratio = $state<number | null>(null);
	/** The member is correcting a scale that is already set. */
	let correcting = $state(false);
	const measuring = $derived(data.scale === null || correcting);

	const START: [Point, Point] = [
		{ x: 0.25, y: 0.5 },
		{ x: 0.75, y: 0.5 }
	];
	const savedLine = (): [Point, Point] =>
		data.scale
			? [
					{ x: data.scale.ax, y: data.scale.ay },
					{ x: data.scale.bx, y: data.scale.by }
				]
			: [{ ...START[0] }, { ...START[1] }];
	const savedLength = () =>
		data.scale
			? (data.scale.length_cm / 100).toLocaleString(getLocale(), {
					maximumFractionDigits: 2,
					useGrouping: false
				})
			: '';
	let line = $state(untrack(savedLine));
	let length = $state(untrack(savedLength));

	/** The whole drawing's width by the line as it stands, to check it against. */
	const measuredCm = $derived.by(() => {
		const cm = lengthInCm(length, 'm');
		if (cm === null || cm < LINE_CM.min || cm > LINE_CM.max || !ratio) return null;
		const [a, b] = line;
		return drawingWidthCm({ ax: a.x, ay: a.y, bx: b.x, by: b.y, length_cm: cm }, ratio);
	});
	const lineTooShort = $derived(ratio !== null && lineShare(line[0], line[1], ratio) < MIN_LINE);
	const drawingCm = $derived(data.scale && ratio ? drawingWidthCm(data.scale, ratio) : null);

	const saveScale: SubmitFunction = (input) => {
		if (lineTooShort) return input.cancel();
		return kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type === 'success') correcting = false;
			}
		})(input);
	};
	const scaleProblem = $derived(form && 'scaleProblem' in form ? form.scaleProblem : null);

	/** Moves made on this page, over what the server last said. */
	let moved = $state<Record<string, Place | null>>({});
	let selected = $state<string | null>(null);
	let planCard = $state<HTMLElement>();

	const sync = new PlaceSync(
		untrack(() => resolve('/(app)/listings/[id]/furniture', { id: data.listing.id })),
		untrack(() => plan),
		() => {
			saveFailure.show(m.fit_gone());
			void reloadPage();
		}
	);

	const placeOf = (id: string): Place | null => {
		if (id in moved) return moved[id];
		const saved = data.places.find((place) => place.furniture_id === id);
		return saved ? { x: saved.x, y: saved.y, turn: saved.turn } : null;
	};
	const pieces = $derived(
		data.furniture.flatMap((piece) => {
			const place = placeOf(piece.id);
			return place ? [{ piece, place }] : [];
		})
	);
	const chosen = $derived(pieces.find(({ piece }) => piece.id === selected) ?? null);

	function put(id: string, place: Place | null, done = true) {
		moved[id] = place;
		if (done) sync.put(id, place);
	}

	function placeNew(id: string) {
		put(id, firstPlace(pieces.length));
		selected = id;
		// The button is below the drawing, which may be out of sight.
		planCard?.scrollIntoView({
			block: 'start',
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
	}

	let editing = $state<string | null>(null);
	const formId = $derived(form && 'id' in form ? form.id : null);
	const problemsOf = (id: string) => ({
		values: formId === id && form && 'values' in form ? form.values : null,
		errors: (formId === id && form && 'errors' in form && form.errors) || {}
	});

	/** A new piece goes straight onto the plan: that is why it was added. */
	const add: SubmitFunction = (input) => {
		const answered = kept({ navigate: false })(input);
		return async (outcome) => {
			const { result } = outcome;
			if (typeof answered === 'function') await answered(outcome);
			if (result.type !== 'success' || !drawingCm) return;
			const { added } = (result.data ?? {}) as { added?: { id: string } };
			if (added) placeNew(added.id);
		};
	};
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success') editing = null;
		}
	});
</script>

<svelte:window
	ononline={() => void sync.send()}
	onbeforeunload={(event: BeforeUnloadEvent) => {
		if (sync.unsent > 0) event.preventDefault();
	}}
/>

{#if measuring}
	<section class="card" aria-labelledby="scale-title">
		<h2 id="scale-title">{m.fit_scale_title()}</h2>
		<p>{m.fit_scale_how()}</p>
		<PlanBoard
			src={plan}
			alt={m.floor_plan_title()}
			bind:line
			measuring
			drawingCm={null}
			pieces={[]}
			bind:selected
			bind:ratio
			onmove={() => {}}
		/>
		<form method="POST" action="?/scale" use:enhance={saveScale}>
			<input type="hidden" name="plan" value={plan} />
			<input type="hidden" name="ax" value={line[0].x} />
			<input type="hidden" name="ay" value={line[0].y} />
			<input type="hidden" name="bx" value={line[1].x} />
			<input type="hidden" name="by" value={line[1].y} />
			<label>
				{m.fit_scale_length()}
				<input
					name="length"
					bind:value={length}
					inputmode="decimal"
					autocomplete="off"
					required
					aria-invalid={scaleProblem === 'length' ? true : undefined}
					aria-describedby="fit-scale-hint"
				/>
			</label>
			<p class="muted small" id="fit-scale-hint">{m.fit_scale_hint()}</p>
			<p class="check" role="status">
				{#if lineTooShort}
					{m.fit_line_short()}
				{:else if measuredCm}
					{m.fit_scale_check({ width: metres(measuredCm) })}
				{/if}
			</p>
			{#if scaleProblem}
				<p class="error" role="alert">
					{scaleProblem === 'length'
						? m.fit_scale_length_error()
						: scaleProblem === 'line'
							? m.fit_line_short()
							: m.error_generic()}
				</p>
			{/if}
			<div class="buttons">
				<button type="submit" disabled={!ratio}>{m.fit_scale_save()}</button>
				{#if correcting}
					<button
						type="button"
						class="secondary"
						onclick={() => {
							correcting = false;
							line = savedLine();
							length = savedLength();
						}}
					>
						{m.fit_cancel()}
					</button>
				{/if}
			</div>
		</form>
	</section>
{:else}
	<section class="card" aria-labelledby="plan-title" bind:this={planCard}>
		<h2 id="plan-title">{m.fit_plan_title()}</h2>
		<PlanBoard
			src={plan}
			alt={m.floor_plan_title()}
			bind:line
			measuring={false}
			{drawingCm}
			{pieces}
			bind:selected
			bind:ratio
			onmove={put}
		/>
		{#if chosen}
			{@const { piece, place } = chosen}
			<div class="chosen" role="group" aria-label={piece.name}>
				<p>
					<strong>{piece.name}</strong>
					<span class="muted">{piece.width_cm} × {piece.depth_cm} cm</span>
				</p>
				<div class="buttons">
					<button
						type="button"
						class="secondary"
						onclick={() => put(piece.id, { ...place, turn: turned(place.turn, 90) })}
					>
						{m.fit_turn()}
					</button>
					<button
						type="button"
						class="secondary"
						onclick={() => put(piece.id, { ...place, turn: turned(place.turn, 15) })}
					>
						{m.fit_turn_little()}
					</button>
					<button type="button" class="secondary" onclick={() => put(piece.id, null)}>
						{m.fit_take_away()}
					</button>
				</div>
			</div>
		{:else}
			<p class="muted">{pieces.length > 0 ? m.fit_drag() : m.fit_none_placed()}</p>
		{/if}
		<p class="saving small" role="status">
			{#if sync.failing}{m.fit_unsaved()}{/if}
		</p>
		<p class="muted small">{m.fit_note()}</p>
		<button
			type="button"
			class="link tap"
			onclick={() => {
				line = savedLine();
				length = savedLength();
				correcting = true;
			}}
		>
			{m.fit_scale_change()}
		</button>
	</section>
{/if}

<section class="card" aria-labelledby="furniture-title">
	<h2 id="furniture-title">{m.furniture_title()}</h2>
	{#if form && 'actionError' in form && form.actionError}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
	{#if data.furniture.length === 0}
		<p>{m.furniture_empty()}</p>
	{:else}
		<ul>
			{#each data.furniture as piece (piece.id)}
				{@const placed = placeOf(piece.id) !== null}
				<li>
					<div class="furniture">
						<p>
							<strong>{piece.name}</strong>
							<span class="muted">{piece.width_cm} × {piece.depth_cm} cm</span>
						</p>
						<div class="buttons">
							{#if !measuring}
								<button
									type="button"
									class="secondary"
									aria-label={placed
										? m.fit_take_away_label({ name: piece.name })
										: m.fit_place_label({ name: piece.name })}
									onclick={() => (placed ? put(piece.id, null) : placeNew(piece.id))}
								>
									{placed ? m.fit_take_away() : m.fit_place()}
								</button>
							{/if}
							<button
								type="button"
								class="link tap"
								aria-expanded={editing === piece.id}
								aria-label={m.furniture_edit_label({ name: piece.name })}
								onclick={() => (editing = editing === piece.id ? null : piece.id)}
							>
								{m.furniture_edit()}
							</button>
						</div>
					</div>
					{#if editing === piece.id}
						<div class="edit">
							<FurnitureForm {piece} {...problemsOf(piece.id)} submit={save} />
							{#if formId === piece.id && form && 'saveError' in form}
								<p class="error" role="alert">{m.error_generic()}</p>
							{/if}
							<form
								method="POST"
								action="?/remove"
								use:enhance={confirmed(
									() => m.furniture_remove_confirm({ name: piece.name }),
									kept({ navigate: false })
								)}
							>
								<input type="hidden" name="id" value={piece.id} />
								<button type="submit" class="danger">{m.furniture_remove()}</button>
							</form>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<h3>{m.furniture_add_title()}</h3>
	{#if form && 'added' in form && form.added}
		<p class="success" role="status">{m.furniture_added({ name: form.added.name })}</p>
	{/if}
	{#if formId === 'new' && form && 'saveError' in form}
		<p class="error" role="alert">
			{form.saveError === 'full' ? m.furniture_full() : m.error_generic()}
		</p>
	{/if}
	{#key form && 'added' in form ? form.added : null}
		<FurnitureForm {...problemsOf('new')} submit={add} />
	{/key}
</section>

<style>
	form {
		margin: 0.75rem 0 0;
	}

	form p {
		margin: 0;
	}

	form label {
		max-width: 16rem;
	}

	.check:empty,
	.saving:empty {
		display: none;
	}

	.check {
		font-weight: 700;
	}

	.saving {
		color: var(--color-error);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	.chosen {
		margin-top: 0.5rem;
	}

	.chosen p {
		margin: 0 0 0.5rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
		padding: 0.6rem 0;
	}

	li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	.furniture {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 0.75rem;
	}

	.furniture p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.edit {
		margin-top: 0.75rem;
	}

	h3 {
		margin: 1rem 0 0.5rem;
	}
</style>
