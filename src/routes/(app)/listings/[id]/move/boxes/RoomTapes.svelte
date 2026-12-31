<script lang="ts">
	// The letter of each room that boxes go to, and the tape the household marks
	// it with (issue #378, spec 7.19): both stand on the labels and the door signs.
	import { roomsInUse, TAPES, tapeLabel, type MovingRoom, type Tape } from '#lib/moving-day.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		rooms,
		boxes,
		ontape
	}: {
		/** With the tape as this phone shows it. */
		rooms: MovingRoom[];
		boxes: { room: string | null }[];
		ontape: (id: string, tape: Tape | null) => void;
	} = $props();

	let used = $derived(roomsInUse(rooms, boxes));
	let chosen = $derived(used.filter((room) => room.tape).length);

	/** The other room with this tape, so that two rooms do not get the same by mistake. */
	const other = (tape: Tape, room: MovingRoom) =>
		used.find((one) => one.tape === tape && one.id !== room.id);
</script>

{#if used.length > 0}
	<details>
		<summary>
			{m.boxes_rooms_title()}
			<span class="small muted">
				{m.boxes_rooms_chosen({ chosen, count: used.length })}
			</span>
		</summary>
		<p class="small muted">{m.boxes_rooms_intro()}</p>
		<ul>
			{#each used as room (room.id)}
				<li>
					<span class="room-letter">
						<span class="visually-hidden">{m.boxes_letter({ letter: room.letter })}</span>
						<span aria-hidden="true">{room.letter}</span>
					</span>
					<label for="tape-{room.id}">
						<span class="visually-hidden">{m.boxes_tape_for({ room: room.name })}</span>
						<span aria-hidden="true">{room.name}</span>
					</label>
					<select
						id="tape-{room.id}"
						value={room.tape ?? ''}
						onchange={(event) =>
							ontape(room.id, (event.currentTarget.value || null) as Tape | null)}
					>
						<option value="">{m.boxes_tape_none()}</option>
						{#each TAPES as tape (tape)}
							{@const taken = other(tape, room)}
							<option value={tape}>
								{taken
									? m.boxes_tape_used({ tape: tapeLabel[tape](), room: taken.name })
									: tapeLabel[tape]()}
							</option>
						{/each}
					</select>
				</li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	details {
		width: 100%;
	}

	summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
		font-weight: 700;
		cursor: pointer;
	}

	summary span {
		margin-left: 0.4rem;
		font-weight: 400;
	}

	p {
		margin: 0 0 0.5rem;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: grid;
		grid-template-columns: 2.75rem minmax(0, 1fr) minmax(0, 13rem);
		align-items: center;
		gap: 0.25rem 0.6rem;
		margin: 0;
		padding-block: 0.4rem;
		border-top: 1px solid var(--color-border);
	}

	li .room-letter {
		justify-self: start;
	}

	label {
		margin: 0;
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	select {
		width: 100%;
		min-height: 2.75rem;
	}

	/* The name gets the row to itself when the two do not fit beside each other. */
	@media (max-width: 26em) {
		li {
			grid-template-columns: 2.75rem minmax(0, 1fr);
		}

		select {
			grid-column: 2;
		}
	}
</style>
