<script lang="ts">
	import { MAX_CODE } from '#lib/day-screen.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The code to a door, only ever on this phone (spec 7.19): no name and no
	 * form, so that nothing can send it. The page keeps it in localStorage.
	 */
	let { home, value = $bindable() }: { home: 'old' | 'new'; value: string } = $props();
</script>

<div class="code">
	<label for="code-{home}">{m.day_code()}</label>
	<input
		id="code-{home}"
		type="text"
		maxlength={MAX_CODE}
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		aria-describedby="code-hint"
		bind:value
	/>
</div>

<style>
	.code {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
		margin-top: 0.5rem;
	}

	label {
		font-weight: 700;
	}

	input {
		flex: 1 1 8rem;
		min-width: 0;
		min-height: 2.75rem;
		font-family: var(--font-carbon);
		font-size: 1.35rem;
		font-weight: 700;
	}
</style>
