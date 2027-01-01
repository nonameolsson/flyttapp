<script lang="ts">
	// The app's one sign for AI: still beside what AI starts or has made, twinkling while it works.
	// The words beside it say so too, so it is never read out.
	let { working = false }: { working?: boolean } = $props();
</script>

<svg class:working viewBox="0 0 20 20" aria-hidden="true">
	<path class="large" d="M8 3.5q1.1 6.4 7.5 7.5-6.4 1.1-7.5 7.5Q6.9 12.1.5 11 6.9 9.9 8 3.5z" />
	<path class="small" d="M16 .5q.5 3 3.5 3.5-3 .5-3.5 3.5-.5-3-3.5-3.5 3-.5 3.5-3.5z" />
</svg>

<style>
	svg {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin-right: 0.2em;
		vertical-align: -0.2em;
		fill: currentColor;
		overflow: visible;
	}

	path {
		transform-box: fill-box;
		transform-origin: center;
	}

	.working path {
		animation: twinkle 1400ms ease-in-out infinite;
	}

	.working .small {
		animation-delay: -700ms;
	}

	@keyframes twinkle {
		50% {
			opacity: 0.35;
			transform: scale(0.55);
		}
	}

	/* Nothing moves; the sign only dims and brightens. */
	@media (prefers-reduced-motion: reduce) {
		.working path {
			animation: dim 2400ms ease-in-out infinite;
		}

		.working .small {
			animation-delay: 0s;
		}
	}

	@keyframes dim {
		50% {
			opacity: 0.35;
		}
	}
</style>
