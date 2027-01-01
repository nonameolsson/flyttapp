<script lang="ts">
	// One subject on the listing page (spec 7.2): its name and its answer in a
	// line or two, with all the detail behind the tap. The answer gives way to
	// the detail, which says the same and more.
	import { browser } from '$app/env';
	import { getContext, onMount, setContext, tick, type Snippet } from 'svelte';

	import type { RowIconName } from '#lib/row-icons.ts';
	import RowIcon from '#lib/RowIcon.svelte';

	type Props = {
		title: string;
		/** What one of the page's own rows is about; its chevron then stands at the far end. */
		icon?: RowIconName;
		/** How many there are, beside the name. */
		count?: number;
		answer?: string | Snippet | null;
		/** What needs a look, in red under the answer. It stays when the row is open. */
		alert?: string | null;
		/** One of the page's own rows, which holds the others. */
		row?: boolean;
		open?: boolean;
		id?: string;
		class?: string;
		children: Snippet;
	};

	let {
		title,
		icon,
		count = 0,
		answer = null,
		alert = null,
		row = false,
		open = $bindable(false),
		id,
		class: extra = '',
		children
	}: Props = $props();

	// A tap before the page has woken up opens the row by itself: it stays as the
	// member left it, instead of folding back when the page takes over.
	const uid = $props.id();
	const early = browser
		? document.querySelector<HTMLDetailsElement>(`details[data-fold="${uid}"]`)?.open
		: undefined;
	// Not until it is mounted: a change made while the page wakes up is undone by it.
	onMount(() => {
		if (early === undefined || early === open) return;
		if (early) void unfold();
		else open = false;
	});

	// A subject inside a row: going there opens the row too.
	type Unfold = () => Promise<void>;
	const around = getContext<Unfold | undefined>('fold');
	setContext('fold', unfold);

	let element = $state<HTMLDetailsElement>();
	/** Opened from elsewhere on the page: at its full height at once, so a scroll to it lands right. */
	let atOnce = $state(false);

	/** Opens it without the movement. */
	export async function unfold() {
		await around?.();
		atOnce = true;
		open = true;
		await tick();
		requestAnimationFrame(() => requestAnimationFrame(() => (atOnce = false)));
	}

	/** Opens it and goes there, the keyboard too: to the field named, or to the fold's own name. */
	export async function show(field?: string) {
		await unfold();
		element?.scrollIntoView({ block: 'start' });
		const target = field ? element?.querySelector<HTMLElement>(field) : null;
		target?.focus({ preventScroll: true });
		if (!target || document.activeElement !== target)
			element?.querySelector('summary')?.focus({ preventScroll: true });
	}
</script>

<details
	class={['part', 'fold', { 'page-row': row, 'with-icon': icon }, extra]}
	{id}
	data-fold={uid}
	data-at-once={atOnce || undefined}
	bind:open
	bind:this={element}
>
	<summary>
		{#if icon}<span class="pictured"><RowIcon name={icon} /></span>{/if}
		<svelte:element this={row ? 'h2' : 'h3'} class="name">
			{title}
			{#if count > 0}<span class="count">{count}</span>{/if}
		</svelte:element>
		{#if answer}
			<span class="answer-room">
				<span class="answers">
					<span class="answer">
						{#if typeof answer === 'string'}{answer}{:else}{@render answer()}{/if}
					</span>
				</span>
			</span>
		{/if}
		{#if alert}<span class="answer alert">{alert}</span>{/if}
	</summary>
	<div class="detail">{@render children()}</div>
</details>

<style>
	/* The whole row opens it: the name beside the chevron, the answer under the name. */
	summary {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 0.1rem 0.6rem;
		min-height: 2.75rem;
		margin: -0.75rem -1rem;
		padding: 0.75rem 1rem;
		cursor: pointer;
		container: fold / inline-size;
	}

	.name {
		margin: 0;
		font-family: var(--font-label);
		font-size: 0.95rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		hyphens: auto;
	}

	.page-row > summary > .name {
		font-size: 1.2rem;
	}

	/* The icon where the chevron stands in the other folds, and the chevron at the far end. */
	.with-icon > summary {
		grid-template-columns: auto minmax(0, 1fr) auto;
	}

	.with-icon > summary::before {
		grid-area: 1 / 3 / span 3;
	}

	.pictured {
		display: flex;
		grid-area: 1 / 1 / span 3;
		align-self: center;
		margin-right: 0.3rem;
	}

	.with-icon > summary .name {
		grid-column: 2;
	}

	/* What is in a row runs from edge to edge, as the rows do. */
	.page-row > .detail {
		margin: 0 -1rem -0.75rem;
		border-top: 1px solid var(--color-border);
		background: color-mix(in srgb, var(--color-bg) 35%, var(--color-surface));
	}

	.count {
		margin-left: 0.25rem;
		font-family: var(--font-carbon);
		font-size: 1rem;
		letter-spacing: 0;
		color: var(--color-carbon);
	}

	/* The answer leaves as the detail grows, so the rows below never jump up. */
	.answer-room {
		grid-column: 2;
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		transition:
			grid-template-rows 220ms cubic-bezier(0.16, 1, 0.3, 1),
			visibility 220ms;
	}

	details[open] > summary .answer-room {
		grid-template-rows: minmax(0, 0fr);
		visibility: hidden;
	}

	details[data-at-once]::details-content,
	details[data-at-once] > summary .answer-room {
		transition: none;
	}

	.answers {
		min-height: 0;
		overflow: hidden;
	}

	.answer {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		font-family: var(--font-body);
		font-size: 0.95rem;
		font-weight: 400;
		line-height: 1.4;
		letter-spacing: 0;
		text-transform: none;
		text-wrap: pretty;
		overflow-wrap: anywhere;
	}

	/* Never cut and never folded away: it is there because it matters. */
	.answer.alert {
		grid-column: 2;
		display: block;
		font-weight: 700;
		color: var(--color-error);
	}

	/* A small phone: a third line, or the answer is cut short. */
	@container fold (max-width: 19rem) {
		.answer {
			-webkit-line-clamp: 3;
			line-clamp: 3;
		}
	}

	/* Enlarged text: two lines would cut the answer short. */
	@container fold (max-width: 15rem) {
		.answer {
			-webkit-line-clamp: 6;
			line-clamp: 6;
			hyphens: auto;
		}
	}

	/* Much enlarged text on a phone: the words need the room. */
	@container fold (max-width: 13rem) {
		.pictured {
			display: none;
		}
	}

	/* Every part of the answer matters, as each warning sign's name does. */
	.whole > summary .answer {
		display: block;
		-webkit-line-clamp: none;
		line-clamp: none;
	}

	/* A warning slip where the row stands (spec 7.9). An outline, since the
	   sheet's own rules between rows would take over a border. */
	.alarmed {
		outline: 1px solid var(--color-error);
		outline-offset: -1px;
	}

	.alarmed > summary .name {
		color: var(--color-error);
	}

	.detail {
		padding-top: 0.75rem;
	}

	/* The detail starts under the row, not over its lower edge: the whole row closes it. */
	details[open] > summary {
		margin-bottom: 0;
	}

	details[open] > .detail {
		padding-top: 0;
	}

	@media (hover: hover) {
		summary:hover {
			background: color-mix(in srgb, var(--color-keyline) 6%, transparent);
		}
	}
</style>
