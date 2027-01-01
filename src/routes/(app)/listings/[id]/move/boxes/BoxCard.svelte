<script lang="ts">
	// One moving box (spec 7.19): its number to write on it, the room it goes to,
	// what is in it, its marks and photos. Everything but the number is optional.
	import { flushSync, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		BOX_MARKS,
		markLabel,
		MAX_BOX_ROOM,
		MAX_CONTENTS,
		MAX_DAMAGE,
		withRooms,
		type BoxProblem,
		type ShownBox
	} from '#lib/moving-boxes.ts';
	import {
		DONE_AS,
		doneLabel,
		ENDS,
		nextEnd,
		type Done,
		type DoneAs,
		type End,
		type Ticks
	} from '#lib/moving-day.ts';
	import { sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import type { BoxSync } from './box-sync.svelte.ts';

	let {
		box,
		sync,
		listingId,
		rooms,
		letter,
		ticks,
		unpack,
		fresh,
		before,
		fromPlan,
		photos,
		full,
		changedBy,
		memberName,
		problemText,
		onphoto,
		onopen,
		onremove,
		onlabel
	}: {
		box: ShownBox;
		sync: BoxSync;
		listingId: string;
		/** The rooms to choose from. */
		rooms: string[];
		/** The room's letter, once it has one. */
		letter: string | null;
		/** Ticking the box off, near the day of the move; null before that. */
		ticks: {
			stamp: (tick: NonNullable<Ticks[End]>) => string;
			ontick: (end: End, on: boolean) => void;
		} | null;
		/** What becomes of the box, once it is in the new home; null before that. */
		unpack: {
			/** The box was opened from the unpacking. */
			asked: boolean;
			stamp: (done: Done) => string;
			ondone: (as: DoneAs | null) => void;
		} | null;
		/** Just made here, to be packed now. */
		fresh: boolean;
		/** The room of the box before this one, for one tap. */
		before: { room: string; number: number } | null;
		/** They are the floor plan's. */
		fromPlan: boolean;
		photos: GridPhoto[];
		/** No room for more photos. */
		full: boolean;
		changedBy: string;
		memberName: (id: string | null) => string;
		problemText: Record<BoxProblem, () => string>;
		onphoto: (from: 'camera' | 'library') => void;
		onopen: (id: string, opener: HTMLElement) => void;
		onremove: () => void;
		/** Before the label is opened: it is made from what is saved. */
		onlabel: (event: MouseEvent) => void;
	} = $props();

	/**
	 * While the box is being packed, the room and what is in it come first. Decided
	 * as the card opens, so that nothing moves under the thumb.
	 */
	const packed = untrack(
		() =>
			!fresh &&
			Boolean(box.room || box.contents.trim() || box.ticks.out || box.done || unpack?.asked)
	);
	/** The room is the one being packed: what goes in the box is all there is to say. */
	const contentsFirst = untrack(() => Boolean((fresh && box.room) || unpack?.asked));
	/** Whoever opens the box wants to know what is in it and say what became of it. */
	const unpacks = untrack(() => Boolean(unpack?.asked));
	/** What becomes of it is asked once it has come, or when unpacking led here. */
	let asksDone = $derived(Boolean(unpack && (box.ticks.in || box.done || unpack.asked)));

	const tickedName = { out: () => m.boxes_day_ticked_out(), in: () => m.boxes_day_ticked_in() };
	const tickName = { out: () => m.boxes_tick_out(), in: () => m.boxes_tick_in() };
	let next = $derived(nextEnd(box.ticks));

	/** The last choice in the list, which asks for a name. */
	const OTHER = '\u0000other';

	/** The card is one box's (`{#key}`); a field left as it goes away has no box to ask. */
	const id = untrack(() => box.id);

	/** Offered as long as the card is open, so that nothing moves under the thumb. */
	const offered = untrack(() => (box.room ? null : before));

	let choices = $derived(withRooms(rooms, [box.room]));
	let writing = $state(false);
	let own = $state('');
	let ownField = $state<HTMLInputElement>();
	let roomSelect = $state<HTMLSelectElement>();
	let roomProblem = $state<string | null>(null);

	function chooseRoom(event: Event & { currentTarget: HTMLSelectElement }) {
		const { value } = event.currentTarget;
		roomProblem = null;
		if (value !== OTHER) {
			writing = false;
			sync.setRoom(id, value);
			return;
		}
		// At once, within the tap: iOS opens the keyboard only then.
		flushSync(() => {
			own = '';
			writing = true;
		});
		ownField?.focus();
	}

	function saveOwn(event?: SubmitEvent) {
		event?.preventDefault();
		const name = own.trim();
		if (name) {
			const problem = sync.setRoom(id, name);
			roomProblem = problem ? problemText[problem]() : null;
			if (problem) return;
		}
		writing = false;
		if (!event) return;
		// The field goes away with its button: back to the list, which now has the name.
		flushSync();
		roomSelect?.focus();
	}

	/** The text being typed, which a save must not tidy under the cursor. */
	let typing = $state<string | null>(null);
	let contents = $derived(typing ?? box.contents);
	/** What broke, asked about once the box has come. */
	let typingDamage = $state<string | null>(null);
	let damageProblem = $state<BoxProblem | null>(null);
	let damageSeen = '';
	/** The words around the number, which is typed as every figure is. */
	let [beforeNumber, afterNumber] = $derived(m.boxes_number({ number: '#' }).split('#'));
	let label = $derived(
		`${resolve('/(app)/listings/[id]/move/boxes/labels.pdf', { id: listingId })}?from=${box.number}&to=${box.number}`
	);
</script>

{#snippet moving()}
	{#if ticks}
		<div class="ticks">
			{#each ENDS as end (end)}
				{@const tick = box.ticks[end]}
				{#if tick}
					<p>
						<strong>{tickedName[end]()}</strong>
						<span class="small muted">
							{tick.waiting ? m.boxes_day_not_sent() : ticks.stamp(tick)}
						</span>
					</p>
				{/if}
			{/each}
			{#if next && !box.done && !asksDone}
				<button
					type="button"
					class="secondary"
					onclick={() => next && !sameTap() && ticks.ontick(next, true)}
				>
					{tickName[next]()}
				</button>
			{/if}
			{#if next !== 'out' && !box.done}
				<button
					type="button"
					class="link"
					onclick={() => ticks.ontick(next === null ? 'in' : 'out', false)}
				>
					{m.boxes_untick()}
				</button>
			{/if}
		</div>
	{/if}

	{#if unpack && asksDone}
		<div class="ticks" role="group" aria-labelledby={box.done ? undefined : 'box-done-ask'}>
			{#if box.done}
				<p>
					<strong>{doneLabel[box.done.as]()}</strong>
					<span class="small muted">
						{box.done.waiting ? m.boxes_day_not_sent() : unpack.stamp(box.done)}
					</span>
				</p>
				<button
					type="button"
					id="box-reopen"
					class="link"
					onclick={() => !sameTap() && unpack.ondone(null)}
				>
					{m.boxes_reopen()}
				</button>
			{:else}
				<p id="box-done-ask" class="ask">{m.boxes_done_ask()}</p>
				{#each DONE_AS as as (as)}
					<button
						type="button"
						class:secondary={as !== 'unpacked' || !box.ticks.in}
						onclick={() => !sameTap() && unpack.ondone(as)}
					>
						{doneLabel[as]()}
					</button>
				{/each}
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet roomField()}
	<div class="field">
		<label for="box-room" class="room-line">
			{m.boxes_room()}
			{#if letter}
				<span class="room-letter">
					<span class="visually-hidden">{m.boxes_letter({ letter })}</span>
					<span aria-hidden="true">{letter}</span>
				</span>
			{/if}
		</label>
		<select
			id="box-room"
			bind:this={roomSelect}
			value={writing ? OTHER : (box.room ?? '')}
			onchange={chooseRoom}
			aria-describedby={fromPlan ? 'box-room-hint' : undefined}
		>
			<option value="">{m.boxes_no_room()}</option>
			{#each choices as room (room)}<option value={room}>{room}</option>{/each}
			<option value={OTHER}>{m.boxes_room_other()}</option>
		</select>
		{#if offered}
			<button
				type="button"
				class="secondary same"
				aria-pressed={box.room === offered.room}
				onclick={() => {
					if (sameTap()) return;
					writing = false;
					roomProblem = null;
					sync.setRoom(id, box.room === offered.room ? '' : offered.room);
				}}
			>
				{m.boxes_room_same(offered)}
			</button>
		{/if}
		{#if writing}
			<form class="own" onsubmit={saveOwn}>
				<label for="box-room-own">{m.boxes_room_own()}</label>
				<div class="own-line">
					<input
						id="box-room-own"
						bind:this={ownField}
						bind:value={own}
						type="text"
						autocomplete="off"
						maxlength={MAX_BOX_ROOM}
						aria-invalid={roomProblem ? 'true' : undefined}
						aria-describedby={roomProblem ? 'box-room-problem' : undefined}
						oninput={() => (roomProblem = null)}
						onblur={() => own.trim() && saveOwn()}
					/>
					<button type="submit" class="secondary">{m.move_save()}</button>
				</div>
				{#if roomProblem}
					<p id="box-room-problem" class="error small" role="alert">{roomProblem}</p>
				{/if}
			</form>
		{/if}
		{#if fromPlan}
			<p class="small muted">
				<span id="box-room-hint">{m.boxes_room_from_plan()}</span>
				<a class="tap" href={resolve('/(app)/listings/[id]/furniture', { id: listingId })}>
					{m.boxes_room_open_plan()}
				</a>
			</p>
		{/if}
	</div>
{/snippet}

{#snippet contentsField()}
	<div class="field">
		<label for="box-contents">{m.boxes_contents()}</label>
		<textarea
			id="box-contents"
			rows="3"
			placeholder={m.boxes_contents_hint()}
			maxlength={MAX_CONTENTS}
			aria-invalid={box.theirs || (box.problem && box.problem !== 'full') ? 'true' : undefined}
			aria-describedby={box.theirs || box.problem ? 'box-contents-problem' : undefined}
			value={contents}
			onfocus={() => {
				typing = box.contents;
				sync.see(box.id, box.contents);
			}}
			oninput={(event) => {
				typing = event.currentTarget.value;
				sync.setContents(box.id, event.currentTarget.value);
			}}
			onblur={() => {
				typing = null;
				sync.send();
			}}></textarea>
		{#if box.theirs}
			<!-- Both wrote at once: neither text goes without a member saying so. -->
			<div class="warning theirs">
				<p id="box-contents-problem" class="small" role="alert">
					{m.boxes_other_contents({ who: memberName(box.theirs.by) })}
					<span class="other">{box.theirs.contents}</span>
				</p>
				<button type="button" class="secondary" onclick={() => sync.settleContents(box.id, 'both')}>
					{m.viewing_keep_both()}
				</button>
				<button type="button" class="link" onclick={() => sync.settleContents(box.id, 'mine')}>
					{m.viewing_keep_mine()}
				</button>
				<button
					type="button"
					class="link"
					onclick={() => {
						typing = null;
						sync.settleContents(box.id, 'theirs');
					}}
				>
					{m.boxes_keep_theirs({ who: memberName(box.theirs.by) })}
				</button>
			</div>
		{:else if box.problem && box.problem !== 'full'}
			<p id="box-contents-problem" class="error small" role="alert">
				{problemText[box.problem]()}
			</p>
		{/if}
	</div>
{/snippet}

{#snippet marksField()}
	<div class="marks" role="group" aria-label={m.boxes_marks()}>
		{#each BOX_MARKS as mark (mark)}
			<button
				type="button"
				class="secondary"
				aria-pressed={box[mark]}
				onclick={() => sync.setMark(box.id, mark, !box[mark])}
			>
				{markLabel[mark]()}
			</button>
		{/each}
	</div>
{/snippet}

{#snippet damageField()}
	{#if asksDone || box.damage}
		<div class="field">
			<label for="box-damage">{m.boxes_damage()}</label>
			<textarea
				id="box-damage"
				rows="2"
				maxlength={MAX_DAMAGE}
				aria-invalid={damageProblem ? 'true' : undefined}
				aria-describedby={damageProblem ? 'box-damage-problem' : 'box-damage-hint'}
				value={typingDamage ?? box.damage}
				onfocus={() => {
					damageSeen = box.damage;
					typingDamage ??= box.damage;
				}}
				oninput={(event) => {
					typingDamage = event.currentTarget.value;
					damageProblem = sync.setDamage(box.id, typingDamage, damageSeen);
				}}
				onblur={() => {
					// What cannot be saved stays in the field, to be changed.
					if (!damageProblem) typingDamage = null;
					sync.send();
				}}></textarea>
			{#if damageProblem}
				<p id="box-damage-problem" class="error small" role="alert">
					{problemText[damageProblem]()}
				</p>
			{:else}
				<p id="box-damage-hint" class="small muted">{m.boxes_damage_hint()}</p>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet photosField()}
	<section class="field" aria-labelledby="box-photos">
		<h3 id="box-photos">{m.boxes_photos()}</h3>
		<PhotoGrid {photos} latest {onopen} />
		<div class="take">
			<button
				type="button"
				class="secondary"
				aria-disabled={full}
				onclick={() => onphoto('camera')}
			>
				{m.viewing_photo_take()}
			</button>
			<button
				type="button"
				class="secondary"
				aria-disabled={full}
				onclick={() => onphoto('library')}
			>
				{m.viewing_photo_choose()}
			</button>
		</div>
		<p class="small muted">{m.boxes_photo_hint()}</p>
	</section>
{/snippet}

<article class="sheet">
	<div class="line">
		<div>
			{#if fresh}<p class="small" id="box-write">{m.boxes_write()}</p>{/if}
			<h2
				id="box-title"
				class:fresh
				tabindex="-1"
				aria-describedby={fresh ? 'box-write' : undefined}
			>
				{beforeNumber}<span class="number">{box.number}</span>{afterNumber}
				{#if fresh && letter}<span class="number" aria-hidden="true">{letter}</span>{/if}
			</h2>
		</div>
		<span class="state small muted">
			{#if box.unsaved}
				<span class="badge muted">{m.viewing_not_saved()}</span>
			{:else}
				{changedBy}
			{/if}
		</span>
	</div>
	{#if box.problem === 'full'}
		<p class="error small" role="alert">{problemText.full()}</p>
	{:else if sync.failed && box.updatedAt === null}
		<p class="warning small">{m.boxes_number_unsure()}</p>
	{/if}

	{#if unpacks}
		{@render contentsField()}
		{@render moving()}
		{@render damageField()}
		{@render photosField()}
		{@render marksField()}
		{@render roomField()}
	{:else}
		{#if packed}{@render moving()}{/if}
		{#if contentsFirst}
			{@render contentsField()}
			{@render roomField()}
		{:else}
			{@render roomField()}
			{@render contentsField()}
		{/if}
		{@render marksField()}
		{#if !packed}{@render moving()}{/if}
		{@render damageField()}
		{@render photosField()}
	{/if}

	<div class="foot">
		<a class="tap" href={label} target="_blank" rel="external" onclick={onlabel}>
			{m.boxes_label_one()}
		</a>
		<button type="button" class="link" onclick={onremove}>{m.boxes_remove()}</button>
	</div>
</article>

<style>
	.sheet {
		display: grid;
		gap: 1rem;
		padding: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}

	h2 {
		margin: 0;
		font-size: 1.2rem;
	}

	/* Read at arm's length, while it is copied onto the box. */
	.number {
		font-family: var(--font-carbon);
		font-size: 1.9rem;
		font-weight: 700;
		line-height: 1.1;
		color: var(--color-carbon);
	}

	.fresh .number {
		font-size: 3rem;
		line-height: 1;
	}

	h3 {
		margin: 0;
		font-size: 1rem;
	}

	/* The space is there from the start: saving must not move the fields under a thumb. */
	.state {
		min-height: 1.75rem;
		display: flex;
		align-items: center;
	}

	p {
		margin: 0;
	}

	/* The letter's place is there before the letter, so that choosing a room moves nothing. */
	.room-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.6rem;
		min-height: 2rem;
	}

	.ask {
		font-weight: 700;
	}

	.ticks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 1rem;
	}

	.ticks p {
		flex: 1 0 100%;
	}

	.ticks button {
		min-height: 2.75rem;
	}

	.field,
	.own {
		display: grid;
		gap: 0.35rem;
		margin: 0;
	}

	select,
	input {
		min-height: 2.75rem;
	}

	select {
		width: 100%;
		max-width: 24rem;
	}

	.own-line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		max-width: 24rem;
	}

	.own-line input {
		flex: 1 1 8rem;
		min-width: 0;
	}

	textarea {
		width: 100%;
		margin: 0;
		field-sizing: content;
		min-height: 5rem;
	}

	.marks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.marks button {
		flex: 1 1 auto;
		min-height: 2.75rem;
		padding-inline: 0.5rem;
	}

	.same {
		justify-self: start;
		max-width: 100%;
		min-height: 2.75rem;
		overflow-wrap: anywhere;
	}

	button[aria-pressed='true'] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	/* High contrast mode drops the fill, so the system's own marks the choice. */
	@media (forced-colors: active) {
		button[aria-pressed='true'] {
			forced-color-adjust: none;
			border-color: Highlight;
			background: Highlight;
			color: HighlightText;
		}
	}

	.take {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.take button {
		flex: 1 1 8rem;
		min-height: 2.75rem;
	}

	.theirs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.9rem;
	}

	.theirs p {
		flex: 1 0 100%;
	}

	.theirs button {
		min-height: 2.75rem;
	}

	.other {
		display: block;
		font-weight: 700;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 1.25rem;
	}

	.foot button {
		min-height: 2.75rem;
	}
</style>
