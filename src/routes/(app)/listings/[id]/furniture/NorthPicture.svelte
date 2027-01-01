<script lang="ts">
	import type { HomeSun } from './home-sun.svelte.ts';

	/** The drawing with an arrow on it that is turned until it points north (spec 7.21). */
	let {
		sun,
		picture,
		mirrored
	}: {
		sun: HomeSun;
		picture: string;
		/** The drawing is shown left to right. */
		mirrored: boolean;
	} = $props();
</script>

<!-- The slider under it says the same in words. -->
<div class="picture" aria-hidden="true">
	<img class:mirrored src={picture} alt="" referrerpolicy="no-referrer" />
	<svg viewBox="-50 -50 100 100" style:transform="rotate({sun.turning ?? 0}deg)">
		<path d="M0 44V-30" />
		<path class="head" d="M0 -46L11 -22H-11Z" />
	</svg>
</div>

<style>
	.picture {
		display: grid;
		place-items: center;
	}

	/* On a low screen the slider under it is in view too. */
	@media (max-width: 63.99rem) and (max-height: 43rem) and (min-height: 28.01rem) {
		:global(.board-frame.slim .solid) .picture.picture.picture {
			height: 24svh;
		}
	}

	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		opacity: 0.6;
	}

	.mirrored {
		transform: scaleX(-1);
	}

	svg {
		position: relative;
		width: min(7rem, 20svh);
		height: min(7rem, 20svh);
		fill: none;
		stroke: var(--color-drawing-line);
		stroke-width: 6;
	}

	.head {
		fill: var(--color-drawing-line);
		stroke: none;
	}
</style>
