<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		drawingWidthCm,
		firstPlace,
		LINE_CM,
		lengthInCm,
		lineShare,
		MAX_ROOM_NAME,
		MAX_ROOMS,
		MIN_LINE,
		roomCm,
		turned,
		type Place,
		type Point,
		type Room
	} from '#lib/furniture.ts';
	import { reloadPage } from '#lib/instant/instant.ts';
	import { confirmed, kept, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { ReadingState } from '#lib/plan-reading.ts';
	import FurnitureForm from './FurnitureForm.svelte';
	import { PlaceSync } from './place-sync.svelte.ts';
	import PlanBoard from './PlanBoard.svelte';
	import type { PageProps } from './$types';

	/** One floor plan with its scale and furniture; a new instance per plan. */
	let { data, form, plan }: Pick<PageProps, 'data' | 'form'> & { plan: string } = $props();

	/** What the keyboard's place moves to when the view it was in is replaced. */
	let goal: 'scale' | 'measure' | 'rooms' | 'pieces' | 'choose' | null = null;
	const lands = (name: typeof goal) => (node: HTMLElement) => {
		if (goal !== name) return;
		goal = null;
		node.focus({ preventScroll: true });
	};

	const metres = (cm: number) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: 1 });

	let ratio = $state<number | null>(null);
	/** The member is correcting a scale that is already set. */
	let correcting = $state(false);
	const measuring = $derived(data.scale === null || correcting);

	const START: [Point, Point] = [
		{ x: 0.25, y: 0.5 },
		{ x: 0.75, y: 0.5 }
	];
	const savedLine = (): [Point, Point] =>
		data.scale
			? [
					{ x: data.scale.ax, y: data.scale.ay },
					{ x: data.scale.bx, y: data.scale.by }
				]
			: [{ ...START[0] }, { ...START[1] }];
	const lengthText = (cm: number) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: 2, useGrouping: false });
	const savedLength = () => (data.scale ? lengthText(data.scale.length_cm) : '');
	let line = $state(untrack(savedLine));
	let length = $state(untrack(savedLength));

	/** The answer to this page's own question to AI, over what was loaded. */
	let asked = $state<ReadingState | null>(null);
	const read = $derived(asked ?? data.reading);
	const reading = $derived(read.status === 'done' ? read.reading : null);
	/** The line on the drawing is the one AI found, as it found it. */
	const suggested = $derived(
		reading?.scale && !data.scale
			? line[0].x === reading.scale.ax &&
					line[0].y === reading.scale.ay &&
					line[1].x === reading.scale.bx &&
					line[1].y === reading.scale.by
			: false
	);

	function useSuggestion() {
		if (!reading?.scale) return;
		const { ax, ay, bx, by, length_cm } = reading.scale;
		line = [
			{ x: ax, y: ay },
			{ x: bx, y: by }
		];
		length = lengthText(length_cm);
	}
	/** Never over a line or a length that the member has begun on. */
	function offer() {
		const untouched =
			length.trim() === '' && line.every((end, i) => end.x === START[i].x && end.y === START[i].y);
		if (!data.scale && untouched) useSuggestion();
	}
	untrack(offer);

	const BUSY_MS = 5_000;
	let left = false;
	/** Has AI read the plan; `tries` is how often to look again while someone else's page does. */
	async function ask(tries = 20) {
		asked = { status: 'busy' };
		const answer = await fetch(
			resolve('/(app)/listings/[id]/furniture/reading', { id: data.listing.id }),
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ plan })
			}
		)
			.then((response) =>
				response.ok && !response.redirected ? (response.json() as Promise<ReadingState>) : null
			)
			.catch(() => null);
		if (left) return;
		if (answer?.status === 'busy' && tries > 0) {
			setTimeout(() => {
				if (!left) void ask(tries - 1);
			}, BUSY_MS);
			return;
		}
		asked = answer && answer.status !== 'busy' ? answer : { status: 'failed', again: true };
		offer();
	}
	onMount(() => {
		if (data.ai && (data.reading.status === 'none' || data.reading.status === 'busy')) void ask();
		return () => {
			left = true;
		};
	});

	const rooms = $derived(data.rooms ?? reading?.rooms ?? []);
	let showRooms = $state(true);
	/** The rooms while they are corrected; null otherwise. */
	let draft = $state<Room[] | null>(null);
	let room = $state<number | null>(null);

	/** Rooms that would be lost by leaving. */
	const roomsUnsaved = $derived(draft !== null && JSON.stringify(draft) !== JSON.stringify(rooms));
	beforeNavigate((navigation) => {
		if (!roomsUnsaved) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.type === 'leave' || !confirm(m.fit_rooms_leave())) navigation.cancel();
	});

	function correctRooms() {
		draft = rooms.map((area) => ({ ...area }));
		room = null;
		selected = null;
	}
	function addRoom() {
		if (!draft || draft.length >= MAX_ROOMS) return;
		draft.push({ name: m.fit_room_new(), x1: 0.4, y1: 0.4, x2: 0.6, y2: 0.6 });
		room = draft.length - 1;
	}
	function removeRoom() {
		if (!draft || room === null) return;
		draft.splice(room, 1);
		goal = 'choose';
		room = null;
	}
	/** Saving was tried with a room that has no name. */
	let nameMissing = $state(false);
	let roomName = $state<HTMLInputElement>();
	const roomNameWrong = $derived(
		nameMissing && draft !== null && room !== null && draft[room]?.name.trim() === ''
	);
	const saveRooms: SubmitFunction = (input) => {
		const nameless = draft?.findIndex(({ name }) => name.trim() === '') ?? -1;
		nameMissing = nameless >= 0;
		if (nameMissing) {
			input.cancel();
			room = nameless;
			void tick().then(() => roomName?.focus());
			return;
		}
		goal = 'rooms';
		return kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type === 'success') draft = null;
				else goal = null;
			}
		})(input);
	};
	const roomSize = (area: Room) => {
		if (!drawingCm || !ratio) return '';
		const { width, depth } = roomCm(area, drawingCm, ratio);
		const one = (cm: number) =>
			(cm / 100).toLocaleString(getLocale(), {
				minimumFractionDigits: 1,
				maximumFractionDigits: 1
			});
		return m.fit_room_size({ width: one(width), depth: one(depth) });
	};

	/** The whole drawing's width by the line as it stands, to check it against. */
	const measuredCm = $derived.by(() => {
		const cm = lengthInCm(length, 'm');
		if (cm === null || cm < LINE_CM.min || cm > LINE_CM.max || !ratio) return null;
		const [a, b] = line;
		return drawingWidthCm({ ax: a.x, ay: a.y, bx: b.x, by: b.y, length_cm: cm }, ratio);
	});
	const lineTooShort = $derived(ratio !== null && lineShare(line[0], line[1], ratio) < MIN_LINE);
	const drawingCm = $derived(data.scale && ratio ? drawingWidthCm(data.scale, ratio) : null);

	const saveScale: SubmitFunction = (input) => {
		if (lineTooShort) return input.cancel();
		const first = data.scale === null;
		if (!first) goal = 'scale';
		return kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type === 'success') correcting = false;
				else goal = null;
				// The view had already changed, and SvelteKit then let go of the focus.
				if (type === 'success' && first) {
					void tick().then(() => planTitle?.focus({ preventScroll: true }));
				}
			}
		})(input);
	};
	const scaleProblem = $derived(form && 'scaleProblem' in form ? form.scaleProblem : null);

	/** Moves made on this page, over what the server last said. */
	let moved = $state<Record<string, Place | null>>({});
	let selected = $state<string | null>(null);
	let planCard = $state<HTMLElement>();
	let planTitle = $state<HTMLElement>();
	let board = $state<{ tell: () => void }>();
	function turn(id: string, place: Place, by: number) {
		put(id, { ...place, turn: turned(place.turn, by) });
		board?.tell();
	}

	const sync = new PlaceSync(
		untrack(() => resolve('/(app)/listings/[id]/furniture', { id: data.listing.id })),
		untrack(() => plan),
		() => {
			saveFailure.show(m.fit_gone());
			void reloadPage();
		}
	);

	const placeOf = (id: string): Place | null => {
		if (id in moved) return moved[id];
		const saved = data.places.find((place) => place.furniture_id === id);
		return saved ? { x: saved.x, y: saved.y, turn: saved.turn } : null;
	};
	const pieces = $derived(
		data.furniture.flatMap((piece) => {
			const place = placeOf(piece.id);
			return place ? [{ piece, place }] : [];
		})
	);
	const chosen = $derived(pieces.find(({ piece }) => piece.id === selected) ?? null);

	function put(id: string, place: Place | null, done = true) {
		moved[id] = place;
		if (done) sync.put(id, place);
	}

	function placeNew(id: string) {
		put(id, firstPlace(pieces.length));
		selected = id;
		// The button is below the drawing, which may be out of sight.
		planCard?.scrollIntoView({
			block: 'start',
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
	}

	let editing = $state<string | null>(null);
	const formId = $derived(form && 'id' in form ? form.id : null);
	const problemsOf = (id: string) => ({
		values: formId === id && form && 'values' in form ? form.values : null,
		errors: (formId === id && form && 'errors' in form && form.errors) || {}
	});

	/** A new piece goes straight onto the plan: that is why it was added. */
	const add: SubmitFunction = (input) => {
		const answered = kept({ navigate: false })(input);
		return async (outcome) => {
			const { result } = outcome;
			if (typeof answered === 'function') await answered(outcome);
			if (result.type !== 'success' || !drawingCm) return;
			const { added } = (result.data ?? {}) as { added?: { id: string } };
			if (added) placeNew(added.id);
		};
	};
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success') editing = null;
		}
	});
</script>

<svelte:window
	ononline={() => void sync.send()}
	onbeforeunload={(event: BeforeUnloadEvent) => {
		if (sync.unsent > 0) event.preventDefault();
	}}
/>

{#if measuring}
	<section class="card" aria-labelledby="scale-title">
		<h2 id="scale-title" tabindex="-1" {@attach lands('measure')}>{m.fit_scale_title()}</h2>
		<div role="status">
			{#if suggested}
				<p class="ai"><strong>{m.fit_ai_scale()}</strong> {m.fit_ai_scale_check()}</p>
			{:else if read.status === 'busy'}
				<p class="ai">{m.fit_ai_busy()}</p>
			{:else if reading?.kind === 'tilted'}
				<p class="ai">{m.fit_ai_tilted()}</p>
			{:else if reading && !reading.scale}
				<p class="ai">{m.fit_ai_no_scale()}</p>
			{/if}
		</div>
		{#if reading?.scale && !suggested}
			<button type="button" class="link tap" onclick={useSuggestion}>{m.fit_ai_use()}</button>
		{:else if data.ai && read.status === 'failed' && read.again}
			<button type="button" class="link tap" onclick={() => void ask()}>{m.fit_ai_again()}</button>
		{/if}
		<p>{suggested ? m.fit_scale_adjust() : m.fit_scale_how()}</p>
		<PlanBoard
			src={plan}
			alt={m.floor_plan_title()}
			bind:line
			measuring
			drawingCm={null}
			pieces={[]}
			bind:selected
			bind:ratio
			onmove={() => {}}
		/>
		<form method="POST" action="?/scale" use:enhance={saveScale}>
			<input type="hidden" name="plan" value={plan} />
			<input type="hidden" name="ax" value={line[0].x} />
			<input type="hidden" name="ay" value={line[0].y} />
			<input type="hidden" name="bx" value={line[1].x} />
			<input type="hidden" name="by" value={line[1].y} />
			<label>
				{m.fit_scale_length()}
				<input
					name="length"
					bind:value={length}
					inputmode="decimal"
					autocomplete="off"
					required
					aria-invalid={scaleProblem === 'length' ? true : undefined}
					aria-describedby="fit-scale-hint"
				/>
			</label>
			<p class="muted small" id="fit-scale-hint">{m.fit_scale_hint()}</p>
			<p class="check" role="status">
				{#if lineTooShort}
					{m.fit_line_short()}
				{:else if measuredCm}
					{m.fit_scale_check({ width: metres(measuredCm) })}
				{/if}
			</p>
			{#if scaleProblem}
				<p class="error" role="alert">
					{scaleProblem === 'length'
						? m.fit_scale_length_error()
						: scaleProblem === 'line'
							? m.fit_line_short()
							: m.error_generic()}
				</p>
			{/if}
			<div class="buttons">
				<button type="submit" disabled={!ratio}>{m.fit_scale_save()}</button>
				{#if correcting}
					<button
						type="button"
						class="secondary"
						onclick={() => {
							goal = 'scale';
							correcting = false;
							line = savedLine();
							length = savedLength();
						}}
					>
						{m.fit_cancel()}
					</button>
				{/if}
			</div>
		</form>
	</section>
{:else if draft}
	<section class="card" aria-labelledby="rooms-title">
		<h2
			id="rooms-title"
			tabindex="-1"
			{@attach (title: HTMLElement) => title.focus({ preventScroll: true })}
		>
			{m.fit_rooms_correct()}
		</h2>
		<p>{m.fit_rooms_how()}</p>
		<PlanBoard
			src={plan}
			alt={m.floor_plan_title()}
			bind:line
			measuring={false}
			{drawingCm}
			pieces={[]}
			bind:selected
			bind:ratio
			onmove={() => {}}
			rooms={draft}
			correcting
			bind:room
			onroom={(i: number, area: Room) => {
				if (draft) draft[i] = area;
			}}
		/>
		<form method="POST" action="?/rooms" use:enhance={saveRooms}>
			<input type="hidden" name="plan" value={plan} />
			<input type="hidden" name="rooms" value={JSON.stringify(draft)} />
			{#if room !== null && draft[room]}
				<label>
					{m.fit_room_name()}
					<input
						bind:value={draft[room].name}
						bind:this={roomName}
						maxlength={MAX_ROOM_NAME}
						autocomplete="off"
						aria-invalid={roomNameWrong ? true : undefined}
						aria-describedby={roomNameWrong ? 'fit-room-name-error' : undefined}
					/>
				</label>
				{#if roomNameWrong}
					<p class="error" role="alert" id="fit-room-name-error">{m.fit_room_name_error()}</p>
				{/if}
				<p class="check">{roomSize(draft[room])}</p>
				<button type="button" class="link tap" onclick={removeRoom}>
					{m.fit_room_remove({ name: draft[room].name })}
				</button>
			{:else}
				<p class="muted" tabindex="-1" {@attach lands('choose')}>{m.fit_room_choose()}</p>
			{/if}
			{#if form && 'roomsProblem' in form && form.roomsProblem}
				<p class="error" role="alert">{m.error_generic()}</p>
			{/if}
			<div class="buttons">
				<button type="submit">{m.fit_rooms_save()}</button>
				<button type="button" class="secondary" onclick={addRoom}>{m.fit_room_add()}</button>
				<button
					type="button"
					class="secondary"
					onclick={() => {
						goal = 'rooms';
						draft = null;
					}}
				>
					{m.fit_cancel()}
				</button>
			</div>
		</form>
	</section>
{:else}
	<section class="card" aria-labelledby="plan-title" bind:this={planCard}>
		<h2 id="plan-title" tabindex="-1" bind:this={planTitle}>{m.fit_plan_title()}</h2>
		<PlanBoard
			bind:this={board}
			src={plan}
			alt={m.floor_plan_title()}
			bind:line
			measuring={false}
			{drawingCm}
			{pieces}
			bind:selected
			bind:ratio
			onmove={put}
			{rooms}
			{showRooms}
		/>
		{#if chosen}
			{@const { piece, place } = chosen}
			<div class="chosen" role="group" aria-label={piece.name}>
				<p>
					<strong>{piece.name}</strong>
					<span class="muted">{piece.width_cm} × {piece.depth_cm} cm</span>
				</p>
				<div class="buttons">
					<button type="button" class="secondary" onclick={() => turn(piece.id, place, 90)}>
						{m.fit_turn()}
					</button>
					<button type="button" class="secondary" onclick={() => turn(piece.id, place, 15)}>
						{m.fit_turn_little()}
					</button>
					<button
						type="button"
						class="secondary"
						onclick={() => {
							goal = 'pieces';
							put(piece.id, null);
						}}
					>
						{m.fit_take_away()}
					</button>
				</div>
			</div>
		{:else}
			<p class="muted" tabindex="-1" {@attach lands('pieces')}>
				{pieces.length > 0 ? m.fit_drag() : m.fit_none_placed()}
			</p>
		{/if}
		<p class="saving small" role="status">
			{#if sync.failing}{m.fit_unsaved()}{/if}
		</p>
		<div class="rooms">
			{#if rooms.length > 0}
				<label class="switch">
					<input type="checkbox" bind:checked={showRooms} />
					{m.fit_rooms_show()}
				</label>
				<details>
					<summary>{m.fit_rooms_list()}</summary>
					<ul>
						{#each rooms as area, i (i)}
							<li><span>{area.name}</span> <span class="muted">{roomSize(area)}</span></li>
						{/each}
					</ul>
				</details>
			{/if}
			<!-- Always here, so that a screen reader hears when AI is done. -->
			<div role="status">
				{#if rooms.length > 0}
					<p class="muted small">{data.rooms ? m.fit_rooms_yours() : m.fit_rooms_ai()}</p>
				{:else if read.status === 'busy'}
					<p class="muted">{m.fit_rooms_busy()}</p>
				{:else if asked}
					<p class="muted">{m.fit_rooms_none()}</p>
				{/if}
			</div>
			{#if rooms.length === 0 && data.ai && read.status === 'failed' && read.again}
				<button type="button" class="link tap" onclick={() => void ask()}>
					{m.fit_ai_again()}
				</button>
			{/if}
			{#if read.status !== 'busy'}
				<button type="button" class="link tap" {@attach lands('rooms')} onclick={correctRooms}>
					{rooms.length > 0 ? m.fit_rooms_correct() : m.fit_rooms_draw()}
				</button>
			{/if}
		</div>
		<p class="muted small">{m.fit_note()}</p>
		<button
			type="button"
			class="link tap"
			{@attach lands('scale')}
			onclick={() => {
				line = savedLine();
				length = savedLength();
				goal = 'measure';
				correcting = true;
			}}
		>
			{m.fit_scale_change()}
		</button>
	</section>
{/if}

<section class="card" aria-labelledby="furniture-title">
	<h2 id="furniture-title">{m.furniture_title()}</h2>
	{#if form && 'actionError' in form && form.actionError}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
	{#if data.furniture.length === 0}
		<p>{m.furniture_empty()}</p>
	{:else}
		<ul>
			{#each data.furniture as piece (piece.id)}
				{@const placed = placeOf(piece.id) !== null}
				<li>
					<div class="furniture">
						<p>
							<strong>{piece.name}</strong>
							<span class="muted">{piece.width_cm} × {piece.depth_cm} cm</span>
						</p>
						<div class="buttons">
							{#if !measuring && !draft}
								<button
									type="button"
									class="secondary"
									aria-label={placed
										? m.fit_take_away_label({ name: piece.name })
										: m.fit_place_label({ name: piece.name })}
									onclick={() => (placed ? put(piece.id, null) : placeNew(piece.id))}
								>
									{placed ? m.fit_take_away() : m.fit_place()}
								</button>
							{/if}
							<button
								type="button"
								class="link tap"
								aria-expanded={editing === piece.id}
								aria-label={m.furniture_edit_label({ name: piece.name })}
								onclick={() => (editing = editing === piece.id ? null : piece.id)}
							>
								{m.furniture_edit()}
							</button>
						</div>
					</div>
					{#if editing === piece.id}
						<div class="edit">
							<FurnitureForm {piece} {...problemsOf(piece.id)} submit={save} />
							{#if formId === piece.id && form && 'saveError' in form}
								<p class="error" role="alert">{m.error_generic()}</p>
							{/if}
							<form
								method="POST"
								action="?/remove"
								use:enhance={confirmed(
									() => m.furniture_remove_confirm({ name: piece.name }),
									kept({ navigate: false })
								)}
							>
								<input type="hidden" name="id" value={piece.id} />
								<button type="submit" class="danger">{m.furniture_remove()}</button>
							</form>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<h3>{m.furniture_add_title()}</h3>
	{#if form && 'added' in form && form.added}
		<p class="success" role="status">{m.furniture_added({ name: form.added.name })}</p>
	{/if}
	{#if formId === 'new' && form && 'saveError' in form}
		<p class="error" role="alert">
			{form.saveError === 'full' ? m.furniture_full() : m.error_generic()}
		</p>
	{/if}
	{#key form && 'added' in form ? form.added : null}
		<FurnitureForm {...problemsOf('new')} submit={add} />
	{/key}
</section>

<style>
	form {
		margin: 0.75rem 0 0;
	}

	form p {
		margin: 0;
	}

	form label {
		max-width: 16rem;
	}

	.check:empty,
	.saving:empty {
		display: none;
	}

	.check {
		font-weight: 700;
	}

	.saving {
		color: var(--color-error);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	.ai {
		margin: 0 0 0.75rem;
		padding: 0.6rem 0.75rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.rooms {
		margin-block: 0.75rem;
	}

	.rooms p {
		margin: 0.25rem 0;
	}

	.switch {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
	}

	.rooms li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.35rem 0;
	}

	.chosen {
		margin-top: 0.5rem;
	}

	.chosen p {
		margin: 0 0 0.5rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
		padding: 0.6rem 0;
	}

	li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	.furniture {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 0.75rem;
	}

	.furniture p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.edit {
		margin-top: 0.75rem;
	}

	h3 {
		margin: 1rem 0 0.5rem;
	}
</style>
