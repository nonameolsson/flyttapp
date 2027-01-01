<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { DOOR_M } from '#lib/plan-model.ts';
	import type { Openings } from './openings.svelte.ts';
	import PlanInput from './PlanInput.svelte';

	/** Under the drawing while windows, doors and the balcony are corrected (issue #399, spec 7.21). */
	let {
		openings,
		plan,
		onaim,
		onstop,
		onsaved
	}: {
		openings: Openings;
		plan: string;
		/** The next tap on the drawing says where the chosen one is. */
		onaim: () => void;
		onstop: () => void;
		onsaved: () => void;
	} = $props();

	const thing = $derived(openings.thing);
	const missing = $derived({
		windows: openings.missing.filter(({ kind }) => kind === 'window').length,
		doors: openings.missing.filter(({ kind }) => kind === 'door').length
	});

	let failed = $state(false);
	/** The chosen one whose typed width is none. */
	let wrong = $state<string | null>(null);
	let widthField = $state<HTMLInputElement>();
	let hint = $state<HTMLElement>();

	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			failed = type === 'failure';
			if (type === 'success') onsaved();
		}
	});
	function add(kind: 'window' | 'door') {
		if (openings.add(kind)) onaim();
	}
	/** The button goes with what it removed. */
	function remove(id: string) {
		openings.remove(id);
		void tick().then(() => hint?.focus({ preventScroll: true }));
	}
	function place(id: string) {
		const at = openings.things.find((one) => one.id === id)?.at;
		openings.chosen = id;
		if (at) openings.move(id, at);
		onaim();
	}
</script>

<form
	method="POST"
	action="?/openings"
	novalidate
	use:enhance={(input) => {
		failed = false;
		if (wrong !== null) {
			openings.chosen = wrong;
			void tick().then(() => widthField?.focus());
			return input.cancel();
		}
		if (!openings.unsaved) {
			input.cancel();
			return onstop();
		}
		return save(input);
	}}
>
	<PlanInput {plan} />
	<input type="hidden" name="windows" value={openings.sent.windows} />
	<input type="hidden" name="doors" value={openings.sent.doors} />
	<input type="hidden" name="rooms" value={openings.sent.rooms} />

	<div role="status" tabindex="-1" class="hint" bind:this={hint}>
		{#if !thing}<p class="muted">{m.opening_choose()}</p>{/if}
	</div>
	{#if thing}
		{#if thing.left}<p>{m.opening_no_wall()}</p>{/if}
		{#if thing.kind === 'balcony'}<p class="muted small">{m.opening_balcony_how()}</p>{/if}
		<div role="status" class="hint">
			{#if openings.isCut}<p>{m.opening_balcony_cut()}</p>{/if}
		</div>
		<div class="fields">
			<label>
				{m.opening_wall()}
				<select
					value={String(openings.walls.now)}
					onchange={(event) => openings.toWall(Number(event.currentTarget.value))}
				>
					{#if openings.walls.now < 0}<option value="-1">{m.opening_wall_choose()}</option>{/if}
					{#each openings.walls.all as wall, i (i)}<option value={String(i)}>{wall}</option>{/each}
				</select>
			</label>
			{#if thing.kind !== 'balcony'}
				{#key thing.id}
					<label>
						{m.opening_width()}
						<input
							value={openings.width ?? ''}
							placeholder={thing.kind === 'door' ? String(DOOR_M * 100) : undefined}
							inputmode="decimal"
							autocomplete="off"
							bind:this={widthField}
							aria-invalid={wrong === thing.id ? true : undefined}
							aria-describedby={wrong === thing.id ? 'opening-width-error' : undefined}
							oninput={(event) => {
								wrong = openings.resize(event.currentTarget.value) ? null : thing.id;
							}}
						/>
					</label>
				{/key}
			{/if}
		</div>
		{#if wrong === thing.id}
			<p class="error" role="alert" id="opening-width-error">
				{thing.kind === 'door' ? m.way_width_error() : m.opening_width_error()}
			</p>
		{/if}
		{#if thing.kind !== 'balcony'}
			<button
				type="button"
				class="link tap"
				onclick={() => {
					wrong = null;
					remove(thing.id);
				}}
			>
				{thing.kind === 'window' ? m.opening_window_remove() : m.opening_door_remove()}
			</button>
		{/if}
	{/if}

	{#if openings.missing.length > 0}
		<section class="missing" aria-labelledby="opening-missing">
			<h3 id="opening-missing">
				{[
					missing.windows > 0 && m.opening_missing_windows({ count: missing.windows }),
					missing.doors > 0 && m.opening_missing_doors({ count: missing.doors })
				]
					.filter(Boolean)
					.join(' ')}
			</h3>
			<p class="muted small">{m.opening_missing_how()}</p>
			<ul>
				{#each openings.missing as { id, label } (id)}
					<li>
						<span>{label}</span>
						<span class="buttons">
							<button
								type="button"
								class="secondary"
								aria-label={m.opening_place_label({ name: label })}
								onclick={() => place(id)}
							>
								{m.opening_place()}
							</button>
							<button
								type="button"
								class="link tap"
								aria-label={m.opening_dismiss_label({ name: label })}
								onclick={() => remove(id)}
							>
								{m.opening_dismiss()}
							</button>
						</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<div class="buttons">
		<button
			type="button"
			class="secondary"
			disabled={openings.isFull.window}
			onclick={() => add('window')}
		>
			{m.opening_window_add()}
		</button>
		<button
			type="button"
			class="secondary"
			disabled={openings.isFull.door}
			onclick={() => add('door')}
		>
			{m.opening_door_add()}
		</button>
	</div>
	{#if failed}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	<div class="bar buttons">
		<button type="submit">{m.opening_save()}</button>
		<button type="button" class="secondary" onclick={onstop}>{m.fit_cancel()}</button>
	</div>
</form>

<style>
	/* Its parts lie among the tools, so that its bar follows from the picture down. */
	form {
		display: contents;
	}

	.hint:focus {
		outline: none;
	}

	.hint:empty {
		display: none;
	}

	.fields {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7rem;
		gap: 0.75rem;
		align-items: end;
	}

	.fields:not(:has(> :nth-child(2))) {
		grid-template-columns: minmax(0, 1fr);
	}

	.fields label {
		max-width: none;
	}

	.link.tap {
		justify-self: start;
		margin-block: 0;
	}

	form .buttons,
	form > .bar.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	.missing {
		display: grid;
		gap: 0.35rem;
		padding: 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.missing h3 {
		font-size: 1rem;
	}

	.missing ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.missing li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
		padding-block: 0.35rem;
	}
</style>
