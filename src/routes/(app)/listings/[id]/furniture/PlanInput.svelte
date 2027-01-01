<script lang="ts">
	import { page } from '$app/state';

	/**
	 * Which drawing a form is about, and that it is shown left to right: what the form sends is
	 * then turned back before it is saved (`drawingOf()` in +page.server.ts).
	 */
	let { plan }: { plan: string } = $props();
</script>

<input type="hidden" name="plan" value={plan} />
{#if page.data.mirrored}<input type="hidden" name="mirrored" value="1" />{/if}
