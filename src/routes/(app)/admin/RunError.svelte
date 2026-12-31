<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/** A failed run in a table: what went wrong in plain words, the raw text behind it. */
	let { title, raw }: { title: string; raw: string } = $props();
</script>

<span class="error">{title}</span>
<details class="small">
	<summary>{m.admin_error_raw()}</summary>
	<code>{raw}</code>
</details>

<style>
	.error {
		display: block;
		min-width: 8.5rem;
	}

	code {
		display: block;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
</style>
