<script lang="ts">
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { formText } from '#lib/form.ts';
	import {
		doorKey,
		parseDoorWidth,
		parseHeight,
		type PlanDoor,
		type Room
	} from '#lib/furniture.ts';
	import { keyboardPick } from '#lib/listings/keyboard-pick.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { DOOR_M, heightOf, type Passage } from '#lib/plan-model.ts';
	import { leastSide, type Carried, type Narrow, type Pose } from '#lib/plan-way.ts';
	import type { NoAnswer, WayIn } from './way-in.svelte.ts';

	/** Under the drawing: whether the chosen piece looks able to be carried in (spec 7.21). */
	let {
		wayIn,
		rooms,
		plan,
		said = $bindable(''),
		onclose
	}: {
		wayIn: WayIn;
		rooms: Room[];
		plan: string;
		/** The answer in one text, for the page's status line. */
		said?: string;
		onclose: () => void;
	} = $props();

	const answer = $derived(wayIn.answer);
	const ASSUMED_CM = Math.round(DOOR_M * 100);

	const OK: Record<Pose, () => string> = {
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
	const STAMP: Record<Carried['level'], () => string> = {
		ok: m.way_stamp_ok,
		tight: m.way_stamp_tight,
		no: m.way_stamp_no
	};
	const NONE: Record<NoAnswer, (values: { least: number }) => string> = {
		parts: () => m.way_none_parts(),
		rug: () => m.way_none_rug(),
		doors: m.way_none_doors,
		room: () => m.way_none_room(),
		way: m.way_none_way
	};

	function doorName(passage: Passage, asFront = true): string {
		if (asFront && passage.door === wayIn.front.door) return m.way_front();
		const names = passage.rooms.flatMap((room) => (room === null ? [] : [rooms[room].name]));
		const name =
			names.length === 2
				? (asFront ? m.way_door_between : m.way_door_short)({ one: names[0], other: names[1] })
				: m.way_door_out({ room: names[0] ?? '' });
		// Two doors between the same rooms are told apart by number.
		const alike = wayIn.passages.filter(({ rooms: [a, b] }) => {
			const [c, d] = passage.rooms;
			return a === c && b === d;
		});
		return alike.length > 1 ? `${name} (${alike.indexOf(passage) + 1})` : name;
	}
	const placeName = (place: Narrow) => {
		if (place.kind === 'room') return rooms[place.room].name;
		const passage = wayIn.passages.find(({ door }) => door === place.door);
		return passage ? doorName(passage) : '';
	};

	/** A width as it is when a member has measured it, and roughly when the app has worked it out. */
	const widthOf = (place: Narrow) =>
		place.kind === 'door' && place.measured && place.wardrobe === null
			? m.way_cm({ cm: place.cm })
			: m.way_cm_about({ cm: place.cm });
	const nameOf = (room: number) => rooms[room]?.name ?? '';

	const verdict = $derived.by(() => {
		if (!answer) return '';
		if (answer.why) return NONE[answer.why]({ least: leastSide(answer.piece) });
		const { level, pose } = answer.carried;
		if (level === 'ok') return OK[pose]();
		return level === 'tight' ? TIGHT[pose]() : m.way_no();
	});
	/** Why it does not get in. */
	const reason = $derived.by(() => {
		if (!answer?.carried?.stop) return '';
		const { stop, high } = answer.carried;
		if (stop.kind === 'turn') return m.way_no_turn({ room: nameOf(stop.room) });
		if (stop.kind !== 'door') return '';
		const least = leastSide(answer.piece);
		const at = { place: placeName(stop), width: widthOf(stop) };
		if (stop.wardrobe !== null)
			return m.way_no_wardrobe({ ...at, least, room: nameOf(stop.wardrobe) });
		return high ? m.way_no_high(at) : m.way_no_door({ ...at, least });
	});
	const narrowest = $derived.by(() => {
		if (!answer?.way?.narrowest || answer.carried.stop?.kind === 'door') return '';
		const { narrowest } = answer.way;
		const at = { place: placeName(narrowest), width: widthOf(narrowest) };
		return narrowest.kind === 'door' && narrowest.wardrobe !== null
			? m.way_narrowest_wardrobe({ ...at, room: nameOf(narrowest.wardrobe) })
			: m.way_narrowest(at);
	});
	/** What can be done about a no: what to try, and which guesses to measure first. */
	const advice = $derived.by(() => {
		if (!answer?.way || answer.carried.level === 'ok') return [];
		const { stop, high, level } = answer.carried;
		const near = answer.way.doors.flatMap(({ passage, measured }, i) => {
			const stopsHere =
				stop?.kind === 'door'
					? passage.door === stop.door
					: stop?.kind !== 'turn' || passage.rooms.includes(stop.room);
			return stopsHere && !measured ? [m.way_try_door({ number: i + 1 })] : [];
		});
		const guesses = [...near, ...(answer.guessedHeight ? [m.way_try_height()] : [])];
		const what = new Intl.ListFormat(getLocale()).format(guesses);
		return [
			...(what ? [m.way_try_measure({ what })] : []),
			...(level === 'no'
				? [stop?.kind === 'turn' || high ? m.way_try_lean() : m.way_try_apart()]
				: [])
		];
	});
	$effect(() => {
		said = answer
			? [m.way_title({ name: answer.piece.name }), verdict, reason, narrowest, ...advice]
					.filter(Boolean)
					.join(' ')
			: '';
	});
	const assumed = $derived(answer?.way?.doors.some(({ measured }) => !measured) ?? false);
	const asksHeight = $derived(
		answer !== null && (answer.way !== null || answer.why === 'doors' || answer.why === 'way')
	);
	/** What the answer rests on that nobody has measured. */
	const rests = $derived(
		[
			assumed && m.way_rests_doors({ cm: ASSUMED_CM }),
			answer?.guessedHeight && asksHeight && m.way_rests_height({ height: answer.guessedHeight })
		]
			.filter(Boolean)
			.join(' ')
	);

	let title = $state<HTMLElement>();
	/** Just asked for: the answer comes into view, and the keyboard's place too when it was far off. */
	$effect(() => {
		if (!wayIn.wanted || !answer || !title) return;
		const { focus } = wayIn.wanted;
		wayIn.wanted = null;
		if (focus) title.focus({ preventScroll: true });
		title.scrollIntoView({ block: 'nearest' });
	});

	const setHeight = (id: string) =>
		wayIn.heights.submit({
			key: [id, `height ${id}`],
			change: (form) => {
				const height = parseHeight(formText(form, 'height')) ?? null;
				return () => height;
			},
			failed: m.way_height_failed,
			retry: true
		});
	let wrongHeight = $state<string | null>(null);

	/** The doors where what was typed is no door's width. */
	const wrong = new SvelteSet<number>();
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
	{@const { piece } = answer}
	<!-- Escape does what the button at the end does. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<section
		class="way"
		aria-labelledby="way-title"
		onkeydown={(event) => {
			if (event.key === 'Escape') onclose();
		}}
	>
		<h3 id="way-title" tabindex="-1" bind:this={title}>{m.way_title({ name: piece.name })}</h3>
		<!-- Stays in sight while what it depends on is changed below. -->
		<div class="verdict">
			{#if answer.carried}
				{@const { level } = answer.carried}
				<span class="stamp" class:good={level === 'ok'} class:status={level === 'tight'}>
					{STAMP[level]()}
				</span>
			{/if}
			<p>{verdict}</p>
		</div>
		{#if reason}<p>{reason}</p>{/if}
		{#if narrowest}<p>{narrowest}</p>{/if}
		{#each advice as line (line)}<p>{line}</p>{/each}
		<!-- With something to measure first, that says it. -->
		{#if rests && advice.length === 0}<p class="muted small">{rests}</p>{/if}
		{#if asksHeight}
			<h4>{m.way_doors()}</h4>
			{#if answer.way?.doors.length}
				<p class="muted small">{m.way_doors_hint()}</p>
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
									if (typed === undefined) {
										wrong.add(passage.door);
										return input.cancel();
									}
									wrong.delete(passage.door);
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
											aria-invalid={wrong.has(passage.door) ? true : undefined}
											aria-describedby="way-door-{passage.door}"
											onchange={(event) => event.currentTarget.form?.requestSubmit()}
										/>
										cm
									</span>
								</label>
								<p id="way-door-{passage.door}" class="small muted">
									{#if wrong.has(passage.door)}
										<span class="error" role="alert">{m.way_width_error()}</span>
									{:else if measured}
										{m.way_measured()}
									{/if}
								</p>
							</form>
						</li>
					{/each}
				</ol>
			{/if}
			{#key piece.id}
				<form
					class="height"
					method="POST"
					action="?/height"
					novalidate
					use:enhance={(input) => {
						const typed = parseHeight(formText(input.formData, 'height'));
						wrongHeight = typed === undefined ? piece.id : null;
						if (typed === undefined || typed === piece.height_cm) return input.cancel();
						return setHeight(piece.id)(input);
					}}
				>
					<input type="hidden" name="id" value={piece.id} />
					<label>
						<span class="name">{m.way_height()}</span>
						<span class="field">
							<input
								name="height"
								value={piece.height_cm ?? ''}
								placeholder={String(heightOf({ ...piece, height_cm: null }))}
								inputmode="decimal"
								autocomplete="off"
								aria-label={m.way_height_of({ name: piece.name })}
								aria-invalid={wrongHeight === piece.id ? true : undefined}
								aria-describedby="way-height-error"
								onchange={(event) => event.currentTarget.form?.requestSubmit()}
							/>
							cm
						</span>
					</label>
					<p id="way-height-error" class="small">
						{#if wrongHeight === piece.id}
							<span class="error" role="alert">{m.furniture_height_error()}</span>
						{/if}
					</p>
				</form>
			{/key}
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
		<p class="ask">{m.way_outside()}</p>
		<div class="end">
			{#if answer.way}
				<details>
					<summary>{m.way_how()}</summary>
					<p class="small">{rests} {m.way_note()}</p>
				</details>
			{/if}
			<button type="button" class="link tap" onclick={onclose}>{m.way_close()}</button>
		</div>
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

	/* Room for the answer under it too, above the tabs at the bottom. */
	h3 {
		scroll-margin-block: calc(var(--app-tabs-height) + 1rem) calc(var(--dock) + 9rem);
	}

	h3:focus {
		outline: none;
	}

	.verdict {
		position: sticky;
		top: var(--app-tabs-height);
		z-index: 1;
		display: grid;
		justify-items: start;
		gap: 0.5rem;
		padding-block: 0.6rem 0.35rem;
		margin-block: -0.35rem;
		background: var(--color-surface);
	}

	.verdict p {
		font-size: 1.2rem;
		font-weight: 700;
		line-height: 1.3;
	}

	/* The numbers' column, so that the fields stand under each other. */
	.height {
		padding-left: 2.1rem;
	}

	p:empty {
		display: none;
	}

	summary {
		padding-block: 0.7rem;
	}

	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 1rem;
	}

	details[open] {
		flex-basis: 100%;
	}

	.link.tap {
		margin-block: 0;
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
		width: 1.6rem;
		height: 1.6rem;
		margin-top: 0.6rem;
		border: 2px solid var(--color-drawing);
		border-radius: 50%;
		background: var(--color-drawing-room);
		color: var(--color-drawing);
		font-size: 0.8rem;
		font-weight: 700;
	}

	li form,
	.height {
		display: grid;
		gap: 0.15rem;
		grid-template-columns: minmax(0, 1fr);
	}

	li label,
	.height label {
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
