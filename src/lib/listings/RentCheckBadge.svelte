<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { formatNumber } from '#lib/listings/labels.ts';
	import type { RentCheck } from '#lib/costs.ts';

	// Whether the household's income meets the landlord's usual rule (spec 7.5).
	// It never shows the income itself.
	let { check, multiple }: { check: RentCheck; multiple: number } = $props();

	let times = $derived(formatNumber(multiple));
	let label = $derived(
		check === 'within'
			? m.rent_check_within({ times })
			: check === 'close'
				? m.rent_check_close({ times })
				: m.rent_check_over({ times })
	);
</script>

<span class="rent-check {check}" title={m.rent_check_hint({ times })}>{label}</span>
