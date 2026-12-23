<script lang="ts">
	// Faults found after the inspection (spec 7.19), each with the day it was
	// found, its room and photos.
	import {
		MAX_FAULT,
		MAX_FAULTS,
		mentionsDoorCode,
		isDay,
		roomLabel,
		shortText,
		shownFaults,
		type InspectionProblem,
		type ShownRoom
	} from '#lib/inspection.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import type { InspectionSync } from './inspection-sync.svelte.ts';

	let {
		faults,
		rooms,
		sync,
		photos,
		full,
		today,
		problemText,
		onphoto,
		onopen,
		onremove,
		onadded
	}: {
		faults: ReturnType<typeof shownFaults>;
		rooms: ShownRoom[];
		sync: InspectionSync;
		photos: GridPhoto[];
		full: boolean;
		today: string;
		problemText: Record<InspectionProblem, () => string>;
		onphoto: (item: string, from: 'camera' | 'library') => void;
		onopen: (id: string, opener: HTMLElement) => void;
		onremove: (id: string) => void;
		onadded: () => void;
	} = $props();

	let language = $derived(getLocale());
	const roomName = (id: string | null) => {
		const room = rooms.find((one) => one.id === id);
		return room ? roomLabel(room) : null;
	};

	let room = $state('');
	let found = $state('');
	let text = $state('');
	let problem = $state<string | null>(null);
	let field = $state<HTMLTextAreaElement>();
	let heading = $state<HTMLElement>();

	/** Where focus goes when a fault is gone. */
	export function focusHeading() {
		heading?.focus();
	}

	/** Names a fault's buttons: its day and the start of what it says. */
	const faultName = (fault: { found_on: string; body: string }) =>
		`${formatQueueDate(fault.found_on, language)}, ${shortText(fault.body)}`;

	function add(event: SubmitEvent) {
		event.preventDefault();
		if (!text.trim()) {
			problem = m.inspection_fault_missing();
			field?.focus();
			return;
		}
		const day = found || today;
		if (!isDay(day) || faults.length >= MAX_FAULTS) {
			problem = isDay(day) ? m.inspection_faults_full() : m.inspection_date_invalid();
			return;
		}
		const refused = sync.addFault(roomName(room) ? room : null, text, day);
		if (refused) {
			problem = problemText[refused]();
			return;
		}
		problem = null;
		text = '';
		found = '';
		onadded();
	}

	function remove(id: string) {
		if (confirm(m.inspection_fault_remove_confirm())) onremove(id);
	}
</script>

<section aria-labelledby="inspection-later">
	<h2 id="inspection-later" tabindex="-1" bind:this={heading}>{m.inspection_later()}</h2>
	<div class="sheet">
		<ul>
			{#each faults as fault (fault.id)}
				{@const item = `fault:${fault.id}`}
				<li>
					<p class="meta small">
						<span class="carbon">{formatQueueDate(fault.found_on, language)}</span>
						{#if roomName(fault.room_id)}<span>· {roomName(fault.room_id)}</span>{/if}
						{#if fault.unsaved}<span class="badge muted">{m.viewing_not_saved()}</span>{/if}
					</p>
					<p class="body">{fault.body}</p>
					{#if fault.problem}
						<p class="error small" role="alert">{problemText[fault.problem]()}</p>
					{/if}
					<PhotoGrid
						photos={photos.filter((photo) => photo.item === item)}
						all={photos}
						layout="strip"
						{onopen}
					/>
					<div class="controls">
						<button
							type="button"
							class="link"
							aria-label={m.viewing_photo_for({ item: faultName(fault) })}
							aria-disabled={full}
							onclick={() => onphoto(item, 'camera')}
						>
							{m.viewing_photo_short()}
						</button>
						<button
							type="button"
							class="link"
							aria-label={m.inspection_choose_for({ room: faultName(fault) })}
							aria-disabled={full}
							onclick={() => onphoto(item, 'library')}
						>
							{m.inspection_choose()}
						</button>
						<button
							type="button"
							class="link"
							aria-label={m.viewing_remove_for({ item: faultName(fault) })}
							onclick={() => remove(fault.id)}
						>
							{m.viewing_remove()}
						</button>
					</div>
				</li>
			{/each}
		</ul>
		<form class="add" onsubmit={add}>
			<p class="small muted">{m.inspection_later_hint()}</p>
			<label>
				{m.inspection_fault_what()}
				<textarea
					bind:this={field}
					rows="2"
					maxlength={MAX_FAULT}
					aria-invalid={problem ? 'true' : undefined}
					aria-describedby={problem ? 'fault-problem' : undefined}
					bind:value={text}
					oninput={() => (problem = null)}></textarea>
			</label>
			{#if mentionsDoorCode(text)}
				<p class="warning small" role="alert">{m.inspection_door_code()}</p>
			{/if}
			<div class="pair">
				<label>
					{m.inspection_fault_room()}
					<select bind:value={room}>
						<option value="">{m.inspection_fault_no_room()}</option>
						{#each rooms as one (one.id)}
							<option value={one.id}>{roomLabel(one)}</option>
						{/each}
					</select>
				</label>
				<label>
					{m.inspection_fault_date()}
					<input type="date" max={today} bind:value={() => found || today, (v) => (found = v)} />
				</label>
			</div>
			<button type="submit" class="secondary">{m.inspection_fault_add()}</button>
			{#if problem}<p id="fault-problem" class="error small" role="alert">{problem}</p>{/if}
		</form>
	</div>
</section>

<style>
	h2 {
		margin: 0 0 0.4rem;
	}

	.sheet {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		margin: 0;
		padding: 0.6rem 0.75rem 0.35rem;
		border-bottom: 1px solid var(--color-border);
	}

	li p {
		margin: 0 0 0.25rem;
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}

	.carbon {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	.body {
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}

	.controls button {
		min-height: 2.75rem;
	}

	.add {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding: 0.75rem;
	}

	.add p {
		margin: 0;
	}

	label {
		display: grid;
		gap: 0.25rem;
		min-width: 0;
	}

	.pair {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.pair label {
		flex: 1 1 10rem;
	}

	select,
	input {
		min-height: 2.75rem;
	}

	.add button {
		justify-self: start;
		min-height: 2.75rem;
	}
</style>
