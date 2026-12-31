<script lang="ts">
	// The bar at the bottom of the viewing and inspection pages: always in reach,
	// saying whether everything is saved, with the page's way on.
	import type { Snippet } from 'svelte';

	let {
		height = $bindable(0),
		warning,
		calm = false,
		message,
		always = false,
		children
	}: {
		/** What the bar covers, for whatever stands above it. */
		height?: number;
		/** The message gets a row of its own, as a warning. */
		warning: boolean;
		/** The row is news, not a warning. */
		calm?: boolean;
		/** Left out when there is nothing to say. */
		message?: Snippet;
		/** Stays in reach on a low screen too, such as a phone held sideways for a photo. */
		always?: boolean;
		/** The buttons. */
		children: Snippet;
	} = $props();

	// The bar covers the bottom of the page: a focused field must stop above it.
	// Set on the page itself, which scrolls: a text field's cursor is scrolled
	// into view by this and not by the field's own scroll-margin.
	let bar = $state<HTMLElement>();
	// A wide page has a header that scrolls away above the page's own part.
	$effect(() => {
		const main = bar?.closest('main');
		if (!main) return;
		const follow = () =>
			main.style.setProperty('--above-page', `${main.getBoundingClientRect().top + scrollY}px`);
		follow();
		addEventListener('resize', follow);
		return () => {
			removeEventListener('resize', follow);
			main.style.removeProperty('--above-page');
		};
	});

	$effect(() => {
		const page = document.documentElement;
		page.style.scrollPaddingBottom = `calc(${height}px + 0.75rem)`;
		// What floats at the bottom, such as the slip about a failed save, stands on the bar.
		page.style.setProperty('--dock', `calc(${height}px + 0.5rem)`);
		return () => {
			page.style.removeProperty('scroll-padding-bottom');
			page.style.removeProperty('--dock');
		};
	});
</script>

<div class="done-bar" class:always bind:this={bar} bind:offsetHeight={height}>
	{#if message}<p class="small" class:warning class:calm>{@render message()}</p>{/if}
	{@render children()}
</div>

<style>
	/* A page shorter than the screen fills it, so that the bar is always at the
	   bottom, with nothing under it. The page's own element is a column too. */
	:global(main:has(.done-bar)) {
		display: flex;
		flex-direction: column;
		padding-bottom: 0;
	}

	@media (min-height: 24.01em) {
		:global(main:has(.done-bar)) {
			min-height: calc(100dvh - var(--above-page, calc(var(--app-tabs-height) + 4px)));
		}
	}

	/* The paddings and heights stop growing with very large text, so the bar
	   does not take the screen. */
	.done-bar {
		position: sticky;
		bottom: 0;
		margin-top: auto;
		z-index: 10;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: min(0.75rem, 14px);
		margin-inline: -0.75rem;
		padding: min(0.6rem, 10px) 0.75rem max(min(0.6rem, 10px), env(safe-area-inset-bottom));
		background: var(--color-surface);
		border-top: 1px solid var(--color-keyline);
	}

	p {
		margin: 0;
		min-width: 0;
	}

	.warning {
		flex: 1 0 100%;
		padding-block: 0.3rem;
	}

	.calm {
		padding-inline: 0;
		border-color: transparent;
		background: none;
	}

	/* The text gives way first, down to its longest word, so the buttons stay
	   on its line. */
	p:not(.warning) {
		flex: 1 1 0;
		min-width: min-content;
	}

	.done-bar > :global(:not(p)) {
		min-height: min(2.75rem, 56px);
		padding-block: min(0.6rem, 10px);
	}

	.done-bar > :global(.button) {
		margin-left: auto;
	}

	/* The narrowest phones. */
	@media (max-width: 22.5em) {
		.done-bar {
			gap: 0.5rem;
		}
	}

	/* A low screen, or large text on a small phone: the page needs the room more. */
	@media (max-height: 24em) {
		.done-bar {
			position: static;
		}

		.done-bar.always {
			padding-block: 4px max(4px, env(safe-area-inset-bottom));
		}
	}

	/* Not in the little that a keyboard leaves of a phone held sideways. */
	@media (min-height: 15em) {
		.done-bar.always {
			position: sticky;
		}

		:global(main:has(.done-bar.always)) {
			min-height: calc(100dvh - var(--above-page, calc(var(--app-tabs-height) + 4px)));
		}
	}

	/* Beside the page's own ground the bar keeps to the column. */
	@media (min-width: 48rem) {
		.done-bar {
			margin-inline: 0;
			border-inline: 1px solid var(--color-keyline);
		}
	}
</style>
