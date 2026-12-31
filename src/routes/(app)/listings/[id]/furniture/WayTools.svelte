<script lang="ts">
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { formText } from '#lib/form.ts';
	import { doorKey, parseDoorWidth, type PlanDoor, type Room } from '#lib/furniture.ts';
	import { keyboardPick } from '#lib/listings/keyboard-pick.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { DOOR_M, type Passage } from '#lib/plan-model.ts';
	import { leastSide, type Narrow, type Pose } from '#lib/plan-way.ts';
	import type { NoAnswer, WayIn } from './way-in.svelte.ts';

	/** Under the drawing: whether the chosen piece looks able to be carried in (spec 7.21). */
	let {
		wayIn,
		rooms,
		plan,
		said = $bindable(''),
		onheight
	}: {
		wayIn: WayIn;
		rooms: Room[];
		plan: string;
		/** The answer in one text, for the page's status line. */
		said?: string;
		/** Opens the form where the piece's height is written. */
		onheight: () => void;
	} = $props();

	const answer = $derived(wayIn.answer);
	const ASSUMED_CM = Math.round(DOOR_M * 100);

	const OK: Record<Pose, (values: { name: string }) => string> = {
		stands: m.way_ok,
		side: m.way_ok_side,
		end: m.way_ok_end,
		lying: m.way_ok_lying
	};
	const TIGHT: typeof OK = {
		stands: m.way_tight,
		side: m.way_tight_side,
		end: m.way_tight_end,
		lying: m.way_tight_lying
	};
	const NONE: Record<NoAnswer, (values: { name: string }) => string> = {
		parts: m.way_none_parts,
		rug: () => m.way_none_rug(),
		doors: () => m.way_none_doors(),
		room: m.way_none_room,
		way: () => m.way_none_way()
	};

	function doorName(passage: Passage, asFront = true): string {
		if (asFront && passage.door === wayIn.front.door) return m.way_front();
		const names = passage.rooms.flatMap((room) => (room === null ? [] : [rooms[room].name]));
		const name =
			names.length === 2
				? m.way_door_between({ one: names[0], other: names[1] })
				: m.way_door_out({ room: names[0] ?? '' });
		// Two doors between the same rooms are told apart by number.
		const alike = wayIn.choices.filter(({ rooms: [a, b] }) => {
			const [c, d] = passage.rooms;
			return a === c && b === d;
		});
		return alike.length > 1 ? `${name} (${alike.indexOf(passage) + 1})` : name;
	}
	const placeName = (place: Narrow) => {
		if (place.kind === 'room') return rooms[place.room].name;
		const passage = wayIn.choices.find(({ door }) => door === place.door);
		return passage ? doorName(passage) : '';
	};

	const verdict = $derived.by(() => {
		if (!answer) return '';
		const { name } = answer.piece;
		if (answer.why) return NONE[answer.why]({ name });
		const { level, pose, stop } = answer.carried;
		if (level === 'ok') return OK[pose]({ name });
		if (level === 'tight') return TIGHT[pose]({ name });
		if (stop?.kind === 'door')
			return m.way_no_door({
				name,
				place: placeName(stop),
				cm: stop.cm,
				least: leastSide(answer.piece)
			});
		return stop?.kind === 'turn'
			? m.way_no_turn({ name, room: rooms[stop.room]?.name ?? '' })
			: m.way_no({ name });
	});
	const narrowest = $derived.by(() => {
		if (!answer?.way?.narrowest || answer.carried.stop?.kind === 'door') return '';
		const { narrowest } = answer.way;
		return m.way_narrowest({ place: placeName(narrowest), cm: narrowest.cm });
	});
	$effect(() => {
		said = `${verdict} ${narrowest}`.trim();
	});
	const assumed = $derived(answer?.way?.doors.some(({ measured }) => !measured) ?? false);

	/** A width that was typed and is no door's. */
	let wrong = $state<number | null>(null);
	const setWidth = (door: PlanDoor) =>
		wayIn.changes.submit({
			key: ['doors', `width ${doorKey(door)}`],
			change: (form) => {
				const width_cm = parseDoorWidth(formText(form, 'width')) ?? null;
				return (doors) => change(doors, door, { width_cm });
			},
			failed: m.way_width_failed,
			retry: true
		});
	const change = (doors: PlanDoor[], at: PlanDoor, what: Partial<PlanDoor>) => [
		...doors.filter((door) => doorKey(door) !== doorKey(at)),
		{ ...(doors.find((door) => doorKey(door) === doorKey(at)) ?? at), ...what }
	];

	let picked = $state<PlanDoor | null>(null);
	let frontForm = $state<HTMLFormElement>();
	let frontList = $state<HTMLSelectElement>();
	/** The arrow keys have moved to a door that is not chosen yet. */
	let waits = $state(false);
	async function pickFront() {
		const door = Number(frontList?.value || NaN);
		if (door === wayIn.front.door && wayIn.front.chosen) return;
		picked = wayIn.doors[door] ?? null;
		await tick();
		frontForm?.requestSubmit();
	}
	const setFront = $derived(
		wayIn.changes.submit({
			key: ['doors', 'front'],
			change: () => {
				const at = picked;
				return (doors) =>
					at
						? change(
								doors.map((door) => ({ ...door, is_front: false })),
								at,
								{ is_front: true }
							)
						: doors;
			},
			failed: m.way_front_failed,
			retry: true
		})
	);
</script>

{#if answer}
	<section class="way" aria-labelledby="way-title">
		<h3 id="way-title">{m.way_title({ name: answer.piece.name })}</h3>
		<div class="answer">
			<p class="verdict">{verdict}</p>
			{#if narrowest}<p>{narrowest}</p>{/if}
		</div>
		{#if answer.way || answer.why === 'way'}
			{#if answer.way?.doors.length}
				<h4>{m.way_doors()}</h4>
				<ol>
					{#each answer.way.doors as { passage, measured }, i (passage.door)}
						{@const door = wayIn.doors[passage.door]}
						<li>
							<span class="number" aria-hidden="true">{i + 1}</span>
							<form
								method="POST"
								action="?/door"
								novalidate
								use:enhance={(input) => {
									const typed = parseDoorWidth(formText(input.formData, 'width'));
									wrong = typed === undefined ? passage.door : null;
									if (typed === undefined) return input.cancel();
									// Enter sends a field that has just sent its change.
									if (typed === door.width_cm) {
										const field = input.formElement.elements.namedItem('width');
										if (field instanceof HTMLInputElement) field.value = String(typed ?? '');
										return input.cancel();
									}
									return setWidth(door)(input);
								}}
							>
								<input type="hidden" name="plan" value={plan} />
								<input type="hidden" name="x" value={door.x} />
								<input type="hidden" name="y" value={door.y} />
								<label>
									<span class="name">{doorName(passage)}</span>
									<span class="field">
										<input
											name="width"
											value={door.width_cm ?? ''}
											placeholder={String(ASSUMED_CM)}
											inputmode="decimal"
											autocomplete="off"
											aria-label={m.way_width_of({ door: doorName(passage) })}
											aria-invalid={wrong === passage.door ? true : undefined}
											aria-describedby="way-door-{passage.door}"
											onchange={(event) => event.currentTarget.form?.requestSubmit()}
										/>
										cm
									</span>
								</label>
								<p id="way-door-{passage.door}" class="small" class:muted={wrong !== passage.door}>
									{#if wrong === passage.door}
										<span class="error" role="alert">{m.way_width_error()}</span>
									{:else}
										{measured ? m.way_measured() : m.way_unmeasured()}
									{/if}
								</p>
							</form>
						</li>
					{/each}
				</ol>
			{/if}
			{#if wayIn.choices.length > 0}
				<form
					method="POST"
					action="?/front"
					bind:this={frontForm}
					onchange={pickFront}
					use:enhance={(input) => (picked ? setFront(input) : input.cancel())}
				>
					<input type="hidden" name="plan" value={plan} />
					<input type="hidden" name="x" value={picked?.x ?? ''} />
					<input type="hidden" name="y" value={picked?.y ?? ''} />
					<label
						{@attach keyboardPick(
							() => void pickFront(),
							(is) => (waits = is)
						)}
					>
						{m.way_front_pick()}
						<select
							value={wayIn.front.door === null ? '' : String(wayIn.front.door)}
							aria-describedby="way-front-hint"
							bind:this={frontList}
						>
							{#if wayIn.front.door === null}<option value="">{m.way_front_none()}</option>{/if}
							{#each wayIn.choices as passage (passage.door)}
								<option value={String(passage.door)}>{doorName(passage, false)}</option>
							{/each}
						</select>
					</label>
					<p class="muted small" id="way-front-hint">
						{#if waits}
							{m.way_front_waits()}
						{:else if wayIn.front.door === null}
							{answer.way ? m.way_from_hall() : m.way_front_missing()}
						{:else if !wayIn.front.chosen}
							{m.way_front_guess()}
						{/if}
					</p>
				</form>
			{/if}
		{/if}
		{#if answer.way}
			{#if assumed}<p>{m.way_assumed({ cm: ASSUMED_CM })}</p>{/if}
			{#if answer.guessedHeight}
				<p>
					{m.way_height({ cm: answer.guessedHeight })}
					<button type="button" class="link" onclick={onheight}>{m.way_height_write()}</button>
				</p>
			{/if}
		{/if}
		<p class="ask">{m.way_outside()}</p>
		{#if answer.way}<p class="muted small">{m.way_note()}</p>{/if}
	</section>
{/if}

<style>
	.way {
		display: grid;
		gap: 0.75rem;
		padding: 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	h4,
	p,
	form {
		margin: 0;
	}

	h3,
	p {
		overflow-wrap: anywhere;
	}

	h4 {
		font-size: 1rem;
	}

	.verdict {
		font-size: 1.1rem;
		font-weight: 700;
	}

	.answer {
		display: grid;
		gap: 0.35rem;
	}

	ol {
		display: grid;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 0.6rem;
		margin: 0;
	}

	/* The same as on the drawing. */
	.number {
		display: grid;
		place-items: center;
		align-self: start;
		width: 1.5rem;
		height: 1.5rem;
		margin-top: 0.6rem;
		border-radius: 50%;
		background: var(--color-drawing-room);
		color: var(--color-drawing);
		font-size: 0.8rem;
		font-weight: 700;
	}

	li form {
		display: grid;
		gap: 0.15rem;
		grid-template-columns: minmax(0, 1fr);
	}

	li label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
		max-width: none;
	}

	.name {
		flex: 1 1 min(8rem, 100%);
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.field {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		max-width: 100%;
	}

	.field input {
		width: 5rem;
		min-width: 0;
	}

	select {
		width: 100%;
	}

	.ask {
		padding-top: 0.75rem;
		border-top: 1px dashed var(--color-keyline);
	}
</style>
