<script lang="ts">
	// The forecast for a part of the move (spec 7.19), with a clear risk in bold. The element
	// around it is the page's own, left out when `weatherOf()` has nothing.
	import { weatherLabel, weatherOf, weatherPieces, type WithForecast } from '#lib/forecast.ts';
	import type { Language } from '#lib/supabase/database.types.ts';

	let {
		part,
		locale,
		/** The town that stands beside it already, which is not said again. */
		beside = null
	}: { part: WithForecast; locale: Language; beside?: string | null } = $props();

	const weather = $derived(weatherOf(part));
</script>

{#if weather}
	{weatherLabel(part, locale, beside)}
	{#each weatherPieces(weather, locale) as { text, risky }, i (i)}{i > 0
			? ', '
			: ''}{#if risky}<strong>{text}</strong>{:else}{text}{/if}{/each}
{/if}
