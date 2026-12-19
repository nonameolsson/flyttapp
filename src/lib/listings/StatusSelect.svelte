<script lang="ts">
	// A listing's status as a stamp that opens the phone's own picker, and
	// sends its form as soon as a status is picked (spec 7.3).
	import { m } from '#lib/paraglide/messages.js';
	import { statusLabel } from '#lib/listings/labels.ts';
	import { STATUS_STEPS, STATUS_ENDINGS } from '#lib/listings/status.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';

	let { status, label }: { status: ListingStatusName; label: string } = $props();
</script>

<select
	class="status-select"
	name="status"
	aria-label={label}
	value={status}
	onchange={(event) => event.currentTarget.form?.requestSubmit()}
>
	<optgroup label={m.status_group_steps()}>
		{#each STATUS_STEPS as step (step)}
			<option value={step}>{statusLabel[step]()}</option>
		{/each}
	</optgroup>
	<optgroup label={m.status_group_endings()}>
		{#each STATUS_ENDINGS as ending (ending)}
			<option value={ending}>{statusLabel[ending]()}</option>
		{/each}
	</optgroup>
	<option value="new">{m.status_unsave()}</option>
</select>
<noscript><button type="submit" class="link">{m.status_save()}</button></noscript>
