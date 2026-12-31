<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { foldTown, townNamed, townPlace, townQuery, type Town } from '#lib/towns.ts';

	/**
	 * The search area's name field, with Swedish towns to pick from as the
	 * member types (spec 7.10). A pick fills the name and calls `onpick`; any
	 * other name is kept as typed, so a place that is not listed still works.
	 * With `pickonleave`, leaving the field picks the town whose name was typed
	 * in full, when only one has it.
	 */
	let {
		id,
		value = $bindable(''),
		invalid = false,
		describedby,
		placeholder,
		required = true,
		endpoint = resolve('/(app)/search/towns'),
		nonetext = m.town_search_none(),
		failedtext = m.town_search_failed(),
		pickonleave = false,
		onpick,
		ontype,
		onshared,
		onunknown,
		onfailed,
		onsearching,
		onenter
	}: {
		id: string;
		value?: string;
		invalid?: boolean;
		describedby?: string;
		placeholder?: string;
		required?: boolean;
		/** Who answers the search: the public page has an endpoint of its own (spec 7.22). */
		endpoint?: string;
		/** What the list says without a match, and when the search failed. */
		nonetext?: string;
		failedtext?: string;
		/** Not where a pick replaces what a member has filled in, as in an area being edited. */
		pickonleave?: boolean;
		onpick: (town: Town) => void;
		/** Called when the member types, which unlinks a picked town. */
		ontype: () => void;
		/** Called when the field is left with a name that several towns have. */
		onshared?: () => void;
		/** Called when the field is left with a name that no town in the list has. */
		onunknown?: () => void;
		/** Called when the field is left with a name whose search failed. */
		onfailed?: () => void;
		/** Called with true when an answer takes long, and with false when it is over. */
		onsearching?: (slow: boolean) => void;
		/** Moves on to the next field. With it, Enter answers this field and never sends the form. */
		onenter?: () => void;
	} = $props();

	let towns = $state<Town[]>([]);
	let open = $state(false);
	let active = $state(-1);
	let failed = $state(false);
	let searched = $state('');
	/** Whether the field has focus: an answer that comes later must not open the list. */
	let here = false;

	const listId = $derived(`${id}-towns`);
	const optionId = (index: number) => `${id}-town-${index}`;

	let timer: ReturnType<typeof setTimeout> | undefined;
	let request: AbortController | undefined;

	/** Asks the server for towns; the answer to an older query is dropped. */
	function search(text: string) {
		clearTimeout(timer);
		request?.abort();
		const query = townQuery(text);
		if (query.length < 2) {
			towns = [];
			searched = '';
			open = false;
			onsearching?.(false);
			return;
		}
		// A short pause, so a fast typist sends one request, not one per letter.
		timer = setTimeout(() => void load(query), 120);
	}

	/** Fetches the towns for a query; an answer that was aborted is dropped. */
	async function load(query: string) {
		const controller = new AbortController();
		request = controller;
		const slow = setTimeout(() => onsearching?.(true), 400);
		controller.signal.addEventListener('abort', () => clearTimeout(slow));
		try {
			const url = `${endpoint}?q=${encodeURIComponent(query)}`;
			const response = await fetch(url, { signal: controller.signal });
			if (!response.ok) throw new Error(String(response.status));
			towns = (await response.json()) as Town[];
			failed = false;
		} catch (error) {
			if (controller.signal.aborted) return;
			console.error('Town search failed', error);
			towns = [];
			failed = true;
		}
		if (controller.signal.aborted) return;
		clearTimeout(slow);
		onsearching?.(false);
		searched = query;
		active = -1;
		open = here;
		if (!here) pickTyped();
	}

	/** Picks the town that was typed in full, once its search has answered. */
	function pickTyped() {
		if (!pickonleave || searched !== townQuery(value)) return;
		const town = townNamed(towns, value);
		if (town) pick(town);
		else if (towns.some((other) => foldTown(other.name) === foldTown(value.trim()))) onshared?.();
		// A search that failed says nothing about the town.
		else if (failed) onfailed?.();
		else onunknown?.();
	}

	function onfocus() {
		here = true;
		// Back in the field, the towns found for what stands in it are there again.
		open = towns.length > 0 && searched === townQuery(value);
	}

	function onblur() {
		here = false;
		open = false;
		pickTyped();
	}

	function oninput() {
		ontype();
		search(value);
	}

	function pick(town: Town) {
		clearTimeout(timer);
		request?.abort();
		value = town.name;
		open = false;
		towns = [];
		active = -1;
		onsearching?.(false);
		onpick(town);
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' && towns.length > 0) {
			event.preventDefault();
			open = true;
			active = (active + 1) % towns.length;
		} else if (event.key === 'ArrowUp' && towns.length > 0) {
			event.preventDefault();
			open = true;
			active = active <= 0 ? towns.length - 1 : active - 1;
		} else if (event.key === 'Enter' && open && active >= 0) {
			// Picks the town instead of sending the form.
			event.preventDefault();
			pick(towns[active]);
		} else if (event.key === 'Enter' && onenter) {
			event.preventDefault();
			// The only town in the list is the one that was meant; a whole name is picked on leaving.
			if (open && towns.length === 1 && searched === townQuery(value)) pick(towns[0]);
			onenter();
		} else if (event.key === 'Escape' && open) {
			event.preventDefault();
			open = false;
		}
	}

	const showList = $derived(open && searched !== '');

	/** How the search went, for a screen reader: the list itself says nothing when it opens. */
	const status = $derived.by(() => {
		if (!showList) return '';
		if (failed) return failedtext;
		if (towns.length === 0) return nonetext;
		return towns.length === 1
			? m.town_search_found_one()
			: m.town_search_found({ count: towns.length });
	});
</script>

<div class="town-picker">
	<input
		{id}
		name="name"
		bind:value
		maxlength="100"
		{required}
		{placeholder}
		autocomplete="off"
		role="combobox"
		aria-autocomplete="list"
		aria-expanded={showList}
		aria-controls={listId}
		aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
		aria-invalid={invalid}
		enterkeyhint={onenter ? 'next' : undefined}
		aria-describedby={describedby}
		{oninput}
		{onkeydown}
		{onfocus}
		{onblur}
	/>
	<ul id={listId} role="listbox" class="towns" hidden={!showList}>
		{#each towns as town, index (town.id)}
			<!-- Chosen with the pointer here and with the arrow keys from the input. -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li
				id={optionId(index)}
				role="option"
				aria-selected={index === active}
				class:active={index === active}
				onmousedown={(event) => event.preventDefault()}
				onclick={() => pick(town)}
			>
				<span class="town-name">{town.name}</span>
				<span class="muted small">{townPlace(town)}</span>
			</li>
		{/each}
		{#if towns.length === 0}
			<li class="towns-empty muted small" role="presentation">
				{failed ? failedtext : nonetext}
			</li>
		{/if}
	</ul>
	<p class="visually-hidden" role="status">{status}</p>
</div>

<style>
	.town-picker {
		position: relative;
	}

	.towns {
		position: absolute;
		z-index: 5;
		left: 0;
		right: 0;
		top: calc(100% + 2px);
		margin: 0;
		padding: 0;
		list-style: none;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: 3px;
		max-height: 18rem;
		overflow-y: auto;
	}

	.towns[hidden] {
		display: none;
	}

	.towns li {
		display: flex;
		flex-direction: column;
		padding: 0.45rem 0.65rem;
		border-bottom: 1px dashed var(--color-border);
		cursor: pointer;
	}

	.towns li:last-child {
		border-bottom: none;
	}

	.towns li.active {
		background: var(--color-bg);
	}

	@media (hover: hover) {
		.towns li[role='option']:hover {
			background: var(--color-bg);
		}
	}

	.towns li.active .town-name {
		text-decoration: underline;
	}

	.towns .towns-empty {
		cursor: default;
	}

	.town-name {
		font-weight: 500;
	}
</style>
