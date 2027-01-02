<script lang="ts">
	// Whose forecast it is and when it was made, once for all the parts that show one (spec 7.19).
	import { forecastMade, type WithForecast } from '#lib/forecast.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language } from '#lib/supabase/database.types.ts';

	let { parts, locale }: { parts: readonly WithForecast[]; locale: Language } = $props();

	const time = $derived(forecastMade(parts, locale));
</script>

{#if time}
	<p class="muted small source">{m.weather_source({ time }, { locale })}</p>
{/if}

<style>
	.source {
		margin: 0;
	}
</style>
