<script lang="ts">
	// The brand mark: a key whose bow is a little house. The window can light up.
	let { lit = false, class: className = '' }: { lit?: boolean; class?: string } = $props();
</script>

<svg class="house-key {className}" class:lit viewBox="0 0 34 18" aria-hidden="true">
	<path class="house" d="M1.5 8.5 7.5 3l6 5.5V16h-12z" />
	<rect class="window" x="5.4" y="9.2" width="4.2" height="3.6" />
	<path class="blade" d="M13.5 10.6h19v1.8h-19zM26.6 12h1.8v3h-1.8zM30.2 12H32v2.2h-1.8z" />
</svg>
