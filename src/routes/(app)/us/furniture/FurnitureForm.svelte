<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { MAX_FURNITURE_NAME, type Furniture, type FurnitureErrors } from '#lib/furniture.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** Adds a piece of furniture, or changes one (spec 7.21). */
	let {
		piece = null,
		values = null,
		errors = {},
		wanting = false,
		submit,
		unsaved = $bindable(false),
		oncancel
	}: {
		piece?: Furniture | null;
		/** What was typed when the form came back with errors. */
		values?: {
			name: string;
			width: string;
			depth: string;
			height: string;
			inParts: boolean;
			wanted: boolean;
			count: string;
		} | null;
		errors?: FurnitureErrors;
		/** A new piece starts as one they don't have yet. */
		wanting?: boolean;
		submit: SubmitFunction;
		/** Something is typed that would be lost by closing the form. */
		unsaved?: boolean;
		/** Closes the form without saving. */
		oncancel?: () => void;
	} = $props();

	/** Usual sizes to start from; the member changes what differs. */
	const COMMON: { name: () => string; width: number; depth: number }[] = [
		{ name: m.furniture_bed_single, width: 90, depth: 200 },
		{ name: m.furniture_bed_medium, width: 140, depth: 200 },
		{ name: m.furniture_bed_double, width: 180, depth: 200 },
		{ name: m.furniture_sofa, width: 220, depth: 95 },
		{ name: m.furniture_armchair, width: 80, depth: 85 },
		{ name: m.furniture_table_small, width: 120, depth: 80 },
		{ name: m.furniture_table_large, width: 180, depth: 90 },
		{ name: m.furniture_chair, width: 45, depth: 50 },
		{ name: m.furniture_coffee_table, width: 110, depth: 60 },
		{ name: m.furniture_desk, width: 120, depth: 70 },
		{ name: m.furniture_bookcase, width: 80, depth: 30 },
		{ name: m.furniture_wardrobe, width: 100, depth: 60 },
		{ name: m.furniture_tv_bench, width: 160, depth: 40 }
	];

	const key = $derived(piece?.id ?? 'new');
	// The form starts from the piece, or from what came back, and is then the member's.
	// svelte-ignore state_referenced_locally
	let name = $state(values?.name ?? piece?.name ?? '');
	// svelte-ignore state_referenced_locally
	let width = $state(values?.width ?? piece?.width_cm.toString() ?? '');
	// svelte-ignore state_referenced_locally
	let depth = $state(values?.depth ?? piece?.depth_cm.toString() ?? '');

	// svelte-ignore state_referenced_locally
	let height = $state(values?.height ?? piece?.height_cm?.toString() ?? '');
	// svelte-ignore state_referenced_locally
	let inParts = $state(values?.inParts ?? piece?.in_parts ?? false);

	// svelte-ignore state_referenced_locally
	const wantedFirst = piece ? piece.choice === 'buy' : wanting;
	// svelte-ignore state_referenced_locally
	let wanted = $state(values?.wanted ?? wantedFirst);

	// svelte-ignore state_referenced_locally
	let count = $state(values?.count || '1');

	$effect(() => {
		unsaved =
			name !== (piece?.name ?? '') ||
			width !== (piece?.width_cm.toString() ?? '') ||
			depth !== (piece?.depth_cm.toString() ?? '') ||
			height !== (piece?.height_cm?.toString() ?? '') ||
			inParts !== (piece?.in_parts ?? false) ||
			wanted !== wantedFirst ||
			(!piece && count !== '1');
	});

	function startFrom(event: Event & { currentTarget: HTMLSelectElement }) {
		const common = COMMON[Number(event.currentTarget.value)];
		if (event.currentTarget.value === '' || !common) return;
		name = common.name();
		width = String(common.width);
		depth = String(common.depth);
	}
</script>

<form method="POST" action={piece ? '?/save' : '?/add'} use:enhance={submit}>
	{#if piece}
		<input type="hidden" name="id" value={piece.id} />
	{:else}
		<label>
			{m.furniture_common()}
			<select onchange={startFrom}>
				<option value="">{m.furniture_common_none()}</option>
				{#each COMMON as common, i (i)}
					<option value={i}>{common.name()}, {common.width} × {common.depth} cm</option>
				{/each}
			</select>
		</label>
	{/if}
	<label>
		{m.furniture_name()}
		<input
			name="name"
			bind:value={name}
			maxlength={MAX_FURNITURE_NAME}
			autocomplete="off"
			required
			aria-invalid={errors.name ? true : undefined}
			aria-describedby={errors.name ? `furniture-name-error-${key}` : undefined}
		/>
	</label>
	{#if errors.name}
		<p class="error" role="alert" id="furniture-name-error-{key}">{m.furniture_name_error()}</p>
	{/if}
	<div class="sizes">
		<label>
			{m.furniture_width()}
			<input
				name="width"
				bind:value={width}
				inputmode="decimal"
				autocomplete="off"
				required
				aria-invalid={errors.width ? true : undefined}
				aria-describedby={errors.width || errors.depth ? `furniture-size-error-${key}` : undefined}
			/>
		</label>
		<label>
			{m.furniture_depth()}
			<input
				name="depth"
				bind:value={depth}
				inputmode="decimal"
				autocomplete="off"
				required
				aria-invalid={errors.depth ? true : undefined}
				aria-describedby={errors.width || errors.depth ? `furniture-size-error-${key}` : undefined}
			/>
		</label>
		<label>
			{m.furniture_height()}
			<input
				name="height"
				bind:value={height}
				inputmode="decimal"
				autocomplete="off"
				aria-invalid={errors.height ? true : undefined}
				aria-describedby={errors.height
					? `furniture-height-error-${key}`
					: `furniture-height-hint-${key}`}
			/>
		</label>
		{#if !piece}
			<label>
				{m.furniture_count()}
				<input
					name="count"
					bind:value={count}
					inputmode="numeric"
					autocomplete="off"
					aria-invalid={errors.count ? true : undefined}
					aria-describedby={errors.count ? 'furniture-count-error' : undefined}
				/>
			</label>
		{/if}
	</div>
	{#if errors.width || errors.depth}
		<p class="error" role="alert" id="furniture-size-error-{key}">{m.furniture_size_error()}</p>
	{/if}
	{#if errors.height}
		<p class="error" role="alert" id="furniture-height-error-{key}">{m.furniture_height_error()}</p>
	{:else}
		<p class="muted small" id="furniture-height-hint-{key}">{m.furniture_height_hint()}</p>
	{/if}
	<label class="switch">
		<input type="checkbox" name="in_parts" bind:checked={inParts} />
		{m.furniture_in_parts()}
	</label>
	<label class="switch">
		<input type="checkbox" name="wanted" bind:checked={wanted} />
		{m.furniture_want()}
	</label>
	{#if errors.count}
		<p class="error" role="alert" id="furniture-count-error">
			{m.furniture_count_error()}
		</p>
	{/if}
	<div class="buttons">
		<button type="submit">{piece ? m.furniture_save() : m.furniture_add()}</button>
		{#if oncancel}
			<button type="button" class="secondary" onclick={oncancel}>{m.fit_cancel()}</button>
		{/if}
	</div>
</form>

<style>
	form {
		max-width: 28rem;
		margin-bottom: 0;
	}

	.sizes {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 6rem), 1fr));
		gap: 0.75rem;
	}

	.switch {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.switch input {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin: 0;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
	}

	p {
		margin: 0;
	}
</style>
