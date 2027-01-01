<script module lang="ts">
	import type { WizardStep } from '#lib/onboarding.ts';

	export type RingTag = {
		step: WizardStep;
		/** What was chosen, or null. */
		value: string | null;
		/** A second, smaller line (the town's listing count). */
		note?: string | null;
	};
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The wizard's progress as a row of key tags hanging from the rule: one
	 * per step. A finished tag shows what was chosen, typed in carbon; the
	 * current tag is outlined; tags still to come are dashed, like missing
	 * data elsewhere in the app. Finished tags link back to their step. On a
	 * replay, every tag with a saved value counts as finished, wherever it
	 * sits, so the member sees what is set and can go straight to it.
	 */
	let {
		tags,
		current,
		replay = false,
		saved = null
	}: {
		tags: RingTag[];
		current: WizardStep;
		replay?: boolean;
		/** The step whose answer was just written: its tag swings and is announced. */
		saved?: WizardStep | null;
	} = $props();

	const labels: Record<WizardStep, () => string> = {
		household: m.onboarding_tag_household,
		name: m.onboarding_tag_name,
		town: m.onboarding_tag_town,
		home: m.onboarding_tag_home,
		new_home: m.onboarding_tag_new_home,
		invite: m.onboarding_tag_invite,
		device: m.onboarding_tag_device
	};

	/**
	 * Amounts come with no-break spaces ("9 000 kr"), which a narrow tag can
	 * only break inside a word; plain spaces let it wrap as "9 000 / kr".
	 */
	function wrappable(value: string): string {
		return value.replace(/[\u00a0\u202f]/g, ' ');
	}

	const currentIndex = $derived(tags.findIndex((tag) => tag.step === current));
</script>

<nav class="ring" aria-label={m.onboarding_ring_label()}>
	<ol>
		{#each tags as tag, i (tag.step)}
			{@const state =
				i === currentIndex
					? 'current'
					: i < currentIndex || (replay && tag.value)
						? 'done'
						: 'todo'}
			<li class="hook {state}" class:just-saved={tag.step === saved}>
				{#if state === 'done'}
					<a class="ring-tag" href="{resolve('/onboarding')}?step={tag.step}">
						<span class="ring-label">{labels[tag.step]()}</span>
						{#if tag.value}
							<span class="ring-value" title={tag.value}>{wrappable(tag.value)}</span>
						{:else}
							<span class="ring-skipped">{m.onboarding_tag_skipped()}</span>
						{/if}
						{#if tag.note}<span class="ring-note">{tag.note}</span>{/if}
					</a>
				{:else}
					<span class="ring-tag" aria-current={state === 'current' ? 'step' : undefined}>
						<span class="ring-label">{labels[tag.step]()}</span>
						{#if state === 'current' && tag.value}
							<span class="ring-value" title={tag.value}>{wrappable(tag.value)}</span>
						{/if}
						{#if tag.note}<span class="ring-note">{tag.note}</span>{/if}
					</span>
				{/if}
			</li>
		{/each}
	</ol>
	<!-- The invitation is told in words on the next step. -->
	{#if saved && saved !== 'invite'}
		<p class="visually-hidden" role="status">
			{m.onboarding_saved({ step: labels[saved]() })}
		</p>
	{/if}
</nav>

<style>
	.ring ol {
		list-style: none;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: 0.4rem;
		max-width: 30rem;
		margin: 0 auto;
		padding: 0 max(0.75rem, env(safe-area-inset-right)) 0 max(0.75rem, env(safe-area-inset-left));
	}

	/* The string from the rule down to the tag's hole */
	.hook {
		display: grid;
		grid-template-rows: auto 1fr;
		justify-items: center;
		min-width: 0;
	}

	/* The string runs from the rule through the tag's hole. */
	.hook::before {
		content: '';
		position: relative;
		z-index: 1;
		width: 1.5px;
		height: calc(0.7rem + 0.55rem);
		margin-bottom: -0.55rem;
		background: var(--color-keyline);
	}

	.hook.todo::before {
		background: var(--color-border);
	}

	/* A small vertical key tag: chamfered top corners and a punched hole,
	   drawn on a layer behind the text so nothing inside is clipped. */
	.ring-tag {
		--cut: 0.55rem;
		--hole: 0.2rem;
		--hole-y: 0.55rem;
		--line: var(--color-keyline);
		--stock: var(--color-surface);
		position: relative;
		isolation: isolate;
		display: grid;
		justify-items: center;
		align-content: start;
		gap: 0.1rem;
		width: 100%;
		min-height: 4.1rem;
		padding: 1.15rem 0.25rem 0.45rem;
		color: var(--color-text);
		text-decoration: none;
		text-align: center;
	}

	.ring-tag::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background:
			radial-gradient(
				circle at 50% var(--hole-y),
				#0000 calc(var(--hole) + 0.5px),
				var(--line) calc(var(--hole) + 1px) calc(var(--hole) + 2px),
				#0000 calc(var(--hole) + 2.5px)
			),
			linear-gradient(
				135deg,
				#0000 calc(var(--cut) - 1px),
				var(--line) calc(var(--cut) - 1px) calc(var(--cut) + 0.5px),
				#0000 calc(var(--cut) + 0.5px)
			),
			linear-gradient(
				225deg,
				#0000 calc(var(--cut) - 1px),
				var(--line) calc(var(--cut) - 1px) calc(var(--cut) + 0.5px),
				#0000 calc(var(--cut) + 0.5px)
			),
			var(--stock);
		background-origin: border-box;
		mask:
			linear-gradient(135deg, #0000 var(--cut), #000 0),
			linear-gradient(225deg, #0000 var(--cut), #000 0),
			radial-gradient(
				circle at 50% var(--hole-y),
				#0000 var(--hole),
				#000 calc(var(--hole) + 0.5px)
			);
		mask-composite: intersect;
	}

	.current .ring-tag::before {
		border-width: 2px;
	}

	/* Still to come: a dashed outline on the ground, like missing data */
	.todo .ring-tag {
		--line: var(--color-border);
		--stock: var(--color-bg);
		color: var(--color-muted);
	}

	.todo .ring-tag::before {
		border-style: dashed;
	}

	.ring-label {
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.75rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Up to two lines, so "Vårt hushåll" or "9 500 kr" fit a narrow tag. */
	.ring-value {
		font-family: var(--font-carbon);
		font-weight: 700;
		font-size: 0.75rem;
		line-height: 1.15;
		color: var(--color-carbon);
		max-width: 100%;
		overflow: hidden;
		hyphens: auto;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.ring-skipped,
	.ring-note {
		font-size: 0.75rem;
		line-height: 1.2;
		color: var(--color-muted);
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ring-skipped {
		padding: 0 0.2rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
	}

	a.ring-tag:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (hover: hover) {
		a.ring-tag:hover .ring-label {
			text-decoration: underline;
			text-underline-offset: 0.18em;
		}
	}

	/* On a narrow phone five tags share about 320px: less padding and
	   tracking, a third line for a long value, and the town's count (also
	   on the step itself) gives way. */
	@media (max-width: 22.5rem) {
		.ring-tag {
			padding-inline: 0.1rem;
		}

		.ring-label {
			letter-spacing: 0;
		}

		.ring-value {
			-webkit-line-clamp: 3;
			line-clamp: 3;
		}

		.ring-note {
			display: none;
		}
	}

	/* The tag whose answer was just saved swings once on its hook. */
	.hook.just-saved .ring-tag {
		transform-origin: 50% 0;
		animation: tag-hung 700ms cubic-bezier(0.16, 1, 0.3, 1) both;
	}

	@keyframes tag-hung {
		0% {
			transform: translateY(-0.35rem) rotate(-4deg);
			opacity: 0.4;
		}
		45% {
			transform: translateY(0) rotate(2deg);
			opacity: 1;
		}
		100% {
			transform: rotate(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.hook.just-saved .ring-tag {
			animation: none;
		}
	}
</style>
