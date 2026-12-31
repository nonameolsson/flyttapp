<script lang="ts">
	// The mark at the top of a phone's bottom sheet: a drag moves the sheet
	// (drag.ts), a tap makes it tall or low.
	type Props = {
		tall: boolean;
		/** Its name, where no other button does the same; otherwise only a finger or a mouse uses it. */
		label?: string;
		ontoggle: () => void;
	};
	let { tall, label, ontoggle }: Props = $props();
</script>

<button
	type="button"
	class="sheet-grip"
	aria-label={label}
	aria-pressed={label ? tall : undefined}
	aria-hidden={label ? undefined : true}
	tabindex={label ? undefined : -1}
	onclick={ontoggle}
></button>
