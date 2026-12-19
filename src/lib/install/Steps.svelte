<script lang="ts">
	import Glyph from './Glyph.svelte';
	import type { Step } from './steps.ts';

	let { steps }: { steps: Step[] } = $props();
</script>

<!-- A numbered how-to; each step shows the button to look for beside its text. -->
<ol class="how-to">
	{#each steps as step, index (index)}
		<li>
			<span class="how-to-no">{index + 1}</span>
			<span class="how-to-glyph">
				{#if step.glyph === 'app'}
					<img src="/icons/icon-192.png" alt="" width="24" height="24" />
				{:else}
					<Glyph name={step.glyph} />
				{/if}
			</span>
			<span class="how-to-text">{step.text()}</span>
		</li>
	{/each}
</ol>
