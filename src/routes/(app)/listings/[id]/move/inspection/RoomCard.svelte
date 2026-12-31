<script lang="ts">
	// One room of the inspection (spec 7.19): how it is, a note and its photos,
	// with its name changed or the room removed under "Change".
	import { flushSync } from 'svelte';
	import {
		CONDITIONS,
		MAX_ROOM_NAME,
		MAX_ROOM_NOTE,
		mentionsDoorCode,
		roomLabel,
		type InspectionProblem,
		type ShownRoom
	} from '#lib/inspection.ts';
	import { m } from '#lib/paraglide/messages.js';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import type { InspectionSync } from './inspection-sync.svelte.ts';

	let {
		room,
		sync,
		photos,
		full,
		changedBy,
		memberName,
		problemText,
		onannounce,
		onphoto,
		onopen,
		onremove
	}: {
		room: ShownRoom;
		sync: InspectionSync;
		/** Every photo of the report, for the numbering at full size. */
		photos: GridPhoto[];
		/** No room for more photos. */
		full: boolean;
		changedBy: string;
		memberName: (id: string | null) => string;
		problemText: Record<InspectionProblem, () => string>;
		/** Read out to a screen reader. */
		onannounce: (text: string) => void;
		onphoto: (item: string, from: 'camera' | 'library') => void;
		onopen: (id: string, opener: HTMLElement) => void;
		onremove: (id: string) => void;
	} = $props();

	const conditionLabel = {
		good: () => m.inspection_good(),
		faults: () => m.inspection_faults()
	};

	let name = $derived(roomLabel(room));
	let item = $derived(`room:${room.id}`);
	let own = $derived(photos.filter((photo) => photo.item === item));

	/** A room with faults asks for the note; otherwise it is opened by hand. */
	let opened = $state(false);
	let typing = $state<string | null>(null);
	let open = $derived(
		Boolean(room.note || opened || typing !== null || room.condition === 'faults')
	);
	let note = $derived(typing ?? room.note);

	let changing = $state(false);
	let renamed = $state('');
	let nameProblem = $state<string | null>(null);
	let summary = $state<HTMLElement>();

	function openNote(event: MouseEvent) {
		const li = (event.currentTarget as HTMLElement).closest('li');
		// At once, within the tap: iOS opens the keyboard only then.
		flushSync(() => (opened = true));
		li?.querySelector('textarea')?.focus();
	}

	function rename(event: SubmitEvent) {
		event.preventDefault();
		const before = name;
		const problem = sync.rename(room.id, renamed);
		nameProblem = problem ? problemText[problem]() : null;
		if (problem) return;
		changing = false;
		// The form folds away: back to what opened it.
		flushSync();
		summary?.focus();
		if (name !== before) onannounce(m.inspection_room_renamed({ room: name }));
	}

	/** Asked first when there is something to lose. */
	function remove() {
		if (
			(room.note || room.condition || own.length > 0) &&
			!confirm(m.inspection_remove_room_confirm({ room: name }))
		)
			return;
		onremove(room.id);
	}
</script>

<li>
	<div class="line">
		<h3>{name}</h3>
		<span class="state small muted">
			{#if room.unsaved}
				<span class="badge muted">{m.viewing_not_saved()}</span>
			{:else if room.condition || room.note}
				{changedBy}
			{/if}
		</span>
	</div>
	<div class="marks" role="group" aria-label={m.inspection_condition_label({ room: name })}>
		{#each CONDITIONS as condition (condition)}
			<button
				type="button"
				class="secondary"
				aria-pressed={room.condition === condition}
				onclick={() => sync.setCondition(room.id, room.condition === condition ? null : condition)}
			>
				{conditionLabel[condition]()}
			</button>
		{/each}
	</div>
	{#if open}
		<textarea
			rows="1"
			aria-label={m.inspection_note_on({ room: name })}
			placeholder={room.condition === 'faults'
				? m.inspection_note_hint_faults()
				: m.inspection_note_hint()}
			aria-invalid={room.problem || room.theirs ? 'true' : undefined}
			aria-describedby={room.problem || room.theirs ? `problem-${room.id}` : undefined}
			maxlength={MAX_ROOM_NOTE}
			value={note}
			onfocus={() => {
				typing = room.note;
				sync.see(room.id, room.note);
			}}
			oninput={(event) => {
				typing = event.currentTarget.value;
				sync.setNote(room.id, event.currentTarget.value);
			}}
			onblur={() => {
				typing = null;
				if (room.unsaved) sync.send();
			}}></textarea>
		{#if mentionsDoorCode(note)}
			<p class="warning small" role="alert">{m.inspection_door_code()}</p>
		{/if}
	{/if}
	{#if room.theirs}
		<!-- Both wrote at once: neither text goes without a member saying so. -->
		<div class="warning theirs">
			<p id="problem-{room.id}" class="small" role="alert">
				{m.inspection_other_note({ who: memberName(room.theirs.by) })}
				<span class="other">{room.theirs.note}</span>
			</p>
			<button type="button" class="secondary" onclick={() => sync.settleNote(room.id, 'both')}>
				{m.viewing_keep_both()}
			</button>
			<button type="button" class="link" onclick={() => sync.settleNote(room.id, 'mine')}>
				{m.viewing_keep_mine()}
			</button>
		</div>
	{:else if room.problem}
		<p id="problem-{room.id}" class="error small" role="alert">{problemText[room.problem]()}</p>
	{/if}
	<PhotoGrid photos={own} all={photos} layout="strip" {onopen} />
	<div class="controls">
		{#if !open}
			<button
				type="button"
				class="link"
				aria-label={m.inspection_note_for({ room: name })}
				onclick={openNote}
			>
				{m.inspection_note()}
			</button>
		{/if}
		<button
			type="button"
			class="link"
			aria-label={m.viewing_photo_for({ item: name })}
			aria-disabled={full}
			onclick={() => onphoto(item, 'camera')}
		>
			{m.viewing_photo_short()}
		</button>
		<button
			type="button"
			class="link"
			aria-label={m.inspection_choose_for({ room: name })}
			aria-disabled={full}
			onclick={() => onphoto(item, 'library')}
		>
			{m.inspection_choose()}
		</button>
		<details
			bind:open={changing}
			ontoggle={() => {
				if (changing) renamed = name;
				nameProblem = null;
			}}
		>
			<summary bind:this={summary} aria-label={m.inspection_change_room_label({ room: name })}>
				{m.inspection_change_room()}
			</summary>
			<form class="rename" onsubmit={rename}>
				<label>
					{m.inspection_room_name()}
					<input
						type="text"
						autocomplete="off"
						maxlength={MAX_ROOM_NAME}
						required={room.kind === 'other'}
						aria-invalid={nameProblem ? 'true' : undefined}
						bind:value={renamed}
					/>
				</label>
				<button type="submit" class="secondary">{m.inspection_rename()}</button>
				{#if nameProblem}<p class="error small" role="alert">{nameProblem}</p>{/if}
			</form>
			<button type="button" class="link remove" onclick={remove}>
				{m.inspection_remove_room()}
			</button>
		</details>
	</div>
</li>

<style>
	li {
		margin: 0;
		padding: 0.6rem 0.75rem 0.35rem;
		border-bottom: 1px solid var(--color-border);
	}

	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}

	h3 {
		margin: 0;
		font-family: var(--font-label);
		font-size: 1.05rem;
		letter-spacing: 0;
		text-transform: none;
		overflow-wrap: anywhere;
	}

	/* The space is there from the start: saving must not move the rows under a thumb. */
	.state {
		min-height: 1.75rem;
		display: flex;
		align-items: center;
	}

	/* One tap says how it is. Never coloured by value, like the score. */
	.marks {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.3rem;
		max-width: 20rem;
		margin-block: 0.25rem;
	}

	.marks button {
		justify-self: stretch;
		min-height: 2.75rem;
	}

	.marks button[aria-pressed='true'] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	textarea {
		width: 100%;
		margin: 0.25rem 0 0.35rem;
		field-sizing: content;
	}

	@supports (field-sizing: content) {
		textarea {
			resize: none;
		}
	}

	.warning.small,
	.error {
		margin: 0 0 0.35rem;
	}

	.theirs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.9rem;
		margin-block: 0.35rem;
	}

	.theirs p {
		flex: 1 0 100%;
		margin: 0;
	}

	.theirs button {
		min-height: 2.75rem;
	}

	.other {
		display: block;
		font-weight: 700;
		white-space: pre-line;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1.25rem;
	}

	.controls > button,
	summary,
	.remove {
		min-height: 2.75rem;
	}

	summary {
		display: inline-flex;
		align-items: center;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}

	details[open] {
		flex-basis: 100%;
	}

	.rename {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 0.5rem;
		margin: 0.25rem 0;
	}

	.rename label {
		display: grid;
		flex: 1 1 10rem;
		gap: 0.25rem;
	}

	.rename input,
	.rename button {
		min-height: 2.75rem;
	}

	.rename p {
		flex-basis: 100%;
		margin: 0;
	}
</style>
