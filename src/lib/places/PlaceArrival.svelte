<script lang="ts">
	// When bus and train trips to one own place should arrive (spec 7.8). Saves
	// on its own when the time is set; one per place, so a save never touches
	// what is typed at another.
	import { enhance } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { clockTime } from '#lib/transit.ts';

	type Props = {
		place: { id: string; name: string; arrive_by: string };
		/** What a post without JavaScript answered about this place. */
		posted?: 'saved' | 'rejected';
	};

	let { place, posted }: Props = $props();

	const save = new Autosave({ refresh: false });
</script>

<form
	method="POST"
	action="?/arrive"
	use:enhance={save.submit}
	{@attach save.form}
	class:quiet={save.status === 'idle' && !posted}
>
	<input type="hidden" name="id" value={place.id} />
	<label>
		<span>
			{m.place_arrive_label()}<span class="visually-hidden">, {place.name}</span>
		</span>
		<input
			name="arrive_by"
			type="time"
			defaultValue={clockTime(place.arrive_by)}
			required
			aria-invalid={save.status === 'invalid' || posted === 'rejected' ? true : undefined}
		/>
	</label>
	<SaveState
		{save}
		idle={posted === 'saved'
			? m.place_arrive_saved()
			: posted === 'rejected'
				? m.place_error_arrive()
				: ''}
		saved={m.place_arrive_saved()}
		invalid={m.place_error_arrive()}
	/>
	<noscript>
		<button type="submit" class="link" aria-label={m.place_arrive_save_label({ name: place.name })}>
			{m.place_arrive_save()}
		</button>
	</noscript>
</form>

<style>
	form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
		margin: 0;
	}

	label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.5rem;
		font-size: 0.875rem;
	}

	input[type='time'] {
		width: auto;
		max-width: 100%;
	}

	form :global(.save-status) {
		margin: 0;
		font-size: 0.875rem;
	}

	/* Nothing to say yet: the status takes no line of its own. */
	.quiet :global(.save-status) {
		min-height: 0;
	}

	form :global(.save-status button) {
		min-height: 2.75rem;
	}
</style>
