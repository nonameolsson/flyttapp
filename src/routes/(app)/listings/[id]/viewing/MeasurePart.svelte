<script lang="ts">
	// "Mät" on the viewing page (issue #346, spec 7.15, 7.21): a few real lengths, with the
	// drawing's own beside them. The page's queue saves them; plan-measure.ts says what they
	// make of the drawing.
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { MAX_ROOM_NAME, roomCm } from '#lib/furniture.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		correctPlan,
		measuredCm,
		measuredText,
		measureKeys,
		measureNext,
		measuresOf,
		percentLonger,
		pointOf,
		roomLabels,
		type Doubt,
		type Measure,
		type MeasureChange,
		type MeasuredSide
	} from '#lib/plan-measure.ts';
	import type { MeasuredPlan } from '#lib/server/plan-measures.ts';
	import { textProblem } from '#lib/viewing.ts';

	let {
		listing,
		plans,
		measures,
		onmeasure,
		onremove,
		invalid = $bindable(false)
	}: {
		listing: string;
		plans: MeasuredPlan[];
		/** In the order they were taken, with what is not saved yet. */
		measures: (Measure & { unsaved: boolean })[];
		onmeasure: (change: MeasureChange) => void;
		/** Takes a room's numbers away; the page can bring them back. */
		onremove: (measure: Measure) => void;
		/** Something typed here is no length, and so is not saved. */
		invalid?: boolean;
	} = $props();

	type Row = {
		/** The room it is saved under; empty for the whole home. */
		id: Pick<Measure, 'plan_url' | 'room' | 'x' | 'y'>;
		label: string;
		measure: (Measure & { unsaved: boolean }) | null;
		/** What stands under each side: the drawing's own length, or the one that follows from others. */
		hints: Partial<Record<MeasuredSide, string>>;
		done: string;
		doubt: Doubt | null;
	};

	/** Each drawing's width over its height, once it has loaded. */
	const ratios = new SvelteMap<string, number>();
	$effect(() => {
		for (const { url, picture, rooms } of untrack(() => plans)) {
			if (rooms.length === 0) continue;
			const image = new Image();
			image.onload = () => ratios.set(url, image.naturalWidth / image.naturalHeight);
			image.src = picture;
		}
	});

	const metres = (cm: number, digits = 2) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: digits, useGrouping: false });

	/**
	 * The measurements as they were when a field was left, until the tap that left it has landed:
	 * a question that opens under a finger moves what the finger is on its way to.
	 */
	let held = $state.raw<typeof measures | null>(null);
	const current = $derived(held ?? measures);
	let isPressed = false;
	let landed: (() => void) | null = null;
	const afterTap = (then: () => void) => {
		landed = then;
		if (!isPressed) land();
	};
	function land() {
		isPressed = false;
		// The click comes after the finger or the button is up.
		setTimeout(() => {
			landed?.();
			landed = null;
		});
	}

	const scaleText = (percent: number) => {
		if (percent === 0) return m.measure_scale();
		return percent > 0
			? m.measure_scale_longer({ percent })
			: m.measure_scale_shorter({ percent: -percent });
	};
	const sheets = $derived(
		plans.map((plan, i) => {
			const own = current.filter(({ plan_url }) => plan_url === plan.url);
			const { rooms, line, pieces } = plan;
			const ratio = ratios.get(plan.url);
			const fit = ratio ? correctPlan(rooms, own, line, ratio) : null;
			const { of, loose } = measuresOf(rooms, own);
			const keys = measureKeys(rooms, own);
			const labels = roomLabels(rooms);
			const hintsOf = (at: number): Row['hints'] => {
				if (!fit?.drawingCm || !ratio) return {};
				const { drawingCm, lineCm, byMeasure, measured } = fit;
				const hint = (key: 'width' | 'depth', isMeasured: boolean) => {
					// Beside a measured side stands the drawing's own length, so that a slip shows.
					const by = isMeasured ? lineCm : drawingCm;
					if (!by) return '';
					const size = metres(roomCm(rooms[at], by, ratio)[key], 1);
					return byMeasure && !isMeasured
						? m.measure_by_yours({ size })
						: m.measure_by_plan({ size });
				};
				return {
					width_cm: hint('width', measured[at].width),
					length_cm: hint('depth', measured[at].length)
				};
			};
			const rows = rooms.map((room, at): Row => ({
				id: { plan_url: plan.url, room: keys[at], ...pointOf(room) },
				label: labels[at],
				measure: of[at],
				hints: hintsOf(at),
				done: fit ? measuredText(fit.measured[at]) : '',
				doubt: fit?.doubts[at] ?? null
			}));
			const next = fit && ratio ? measureNext(fit, pieces, ratio) : null;
			const scale = fit?.byMeasure ? scaleText(percentLonger(fit)) : '';
			return { plan, number: i + 1, rows, next, scale, loose };
		})
	);

	/** Rooms on no drawing, and those a member has taken off it since. */
	let named = $state<string[]>([]);
	const plain = (measure: (typeof measures)[number]): Row => {
		const { plan_url, room, x, y } = measure;
		return {
			id: { plan_url, room, x, y },
			label: room,
			measure,
			hints: {},
			done: '',
			doubt: null
		};
	};
	const loose = $derived.by((): Row[] => {
		const urls = new Set(plans.map(({ url }) => url));
		const saved = [
			...current.filter(({ plan_url, room }) => room !== '' && !urls.has(plan_url)),
			...sheets.flatMap((sheet) => sheet.loose)
		];
		const waiting = named.filter(
			(name) => !saved.some(({ plan_url, room }) => plan_url === '' && room === name)
		);
		return [
			...saved.map(plain),
			...waiting.map((room): Row => ({
				id: { plan_url: '', room, x: null, y: null },
				label: room,
				measure: null,
				hints: {},
				done: '',
				doubt: null
			}))
		];
	});
	const ceiling = $derived<Row>({
		id: { plan_url: '', room: '', x: null, y: null },
		label: '',
		measure: current.find(({ room }) => room === '') ?? null,
		hints: {},
		done: '',
		doubt: null
	});

	const fieldOf = (row: Row, side: MeasuredSide) => `${row.id.plan_url}\n${row.id.room}\n${side}`;
	/** What stands in a field that is being typed in, or that holds no length. */
	const typed = new SvelteMap<string, string>();
	const wrong = new SvelteMap<string, true>();
	$effect(() => {
		invalid = wrong.size > 0;
	});

	/** Saves what was typed when it is a length; one that is not stays in its field. */
	function commit(row: Row, side: MeasuredSide) {
		const field = fieldOf(row, side);
		const text = typed.get(field);
		if (text === undefined) return;
		const cm = text.trim() === '' ? null : measuredCm(text, side);
		if (cm === null && text.trim() !== '') {
			wrong.set(field, true);
			return;
		}
		wrong.delete(field);
		if (cm === (row.measure?.[side] ?? null)) return;
		// Still in the list when its last number is taken back.
		if (row.id.plan_url === '' && row.id.room && !named.includes(row.id.room))
			named.push(row.id.room);
		onmeasure({ ...row.id, [side]: cm, confirmed: false });
	}

	// A phone that is locked or a page that is left never says that the field was.
	onMount(() => {
		const save = () => {
			if (document.visibilityState === 'hidden') last?.();
		};
		document.addEventListener('visibilitychange', save);
		return () => {
			document.removeEventListener('visibilitychange', save);
			last?.();
		};
	});
	/** Saves the field being typed in. */
	let last: (() => void) | null = null;

	/** The button that was pressed goes away; its room's name is next, which opens no keyboard. */
	const toName = (item: HTMLElement | null) =>
		tick().then(() => {
			const name = item?.isConnected ? item.querySelector<HTMLElement>('.line') : null;
			(name ?? nameField)?.focus({ preventScroll: true });
		});

	function answer(row: Row, change: Partial<MeasureChange>, from: HTMLElement) {
		held = null;
		onmeasure({ ...row.id, ...change });
		void toName(from.closest('li'));
	}

	function remove(row: Row, from: HTMLElement) {
		if (!row.measure) return;
		held = null;
		for (const side of ['width_cm', 'length_cm', 'height_cm'] as const) {
			typed.delete(fieldOf(row, side));
			wrong.delete(fieldOf(row, side));
		}
		if (row.id.plan_url === '') named = named.filter((name) => name !== row.id.room);
		const item = from.closest('li');
		onremove(row.measure);
		void toName(item);
	}

	let name = $state('');
	let nameField = $state<HTMLInputElement>();
	let nameProblem = $state<string | null>(null);
	let part = $state<HTMLElement>();
	function addRoom(event: SubmitEvent) {
		event.preventDefault();
		const room = name.trim();
		if (!room) return;
		const isTaken = [...sheets.flatMap(({ rows }) => rows), ...loose].some(
			({ label }) => label.toLocaleLowerCase() === room.toLocaleLowerCase()
		);
		nameProblem = isTaken
			? m.viewing_exists()
			: textProblem(room, MAX_ROOM_NAME)
				? m.viewing_personnummer()
				: null;
		if (nameProblem) return;
		named.push(room);
		name = '';
		void tick().then(() =>
			part?.querySelector<HTMLElement>(`[data-room="${CSS.escape(room)}"] input`)?.focus()
		);
	}

	const offText = ({ off: { side, cm } }: Doubt) => {
		const by = { cm: Math.abs(cm) };
		if (side === 'width_cm') return cm > 0 ? m.measure_wider(by) : m.measure_narrower(by);
		return cm > 0 ? m.measure_longer(by) : m.measure_shorter(by);
	};
	const sideName = (side: MeasuredSide) =>
		side === 'width_cm' ? m.measure_side_width() : m.measure_side_length();
	const furnitureUrl = $derived(resolve('/(app)/listings/[id]/furniture', { id: listing }));
	const roomSides = [
		['width_cm', m.measure_width()],
		['length_cm', m.measure_length()]
	] as const;
	const uid = $props.id();
</script>

{#snippet field(row: Row, side: MeasuredSide, title: string, hint: string)}
	{@const key = fieldOf(row, side)}
	{@const id = `${uid}-${side}-${row.id.plan_url}-${row.id.room}`.replace(/\s/g, '_')}
	{@const saved = row.measure?.[side] ?? null}
	{@const isWrong = wrong.has(key)}
	<div class="field">
		<label for={id}>
			<span aria-hidden="true">{title}</span>
			<span class="visually-hidden">
				{row.label ? m.measure_label({ side: title, room: row.label }) : title}
			</span>
		</label>
		<input
			{id}
			type="text"
			inputmode="decimal"
			autocomplete="off"
			enterkeyhint="done"
			placeholder="m"
			value={typed.get(key) ?? (saved === null ? '' : metres(saved))}
			aria-invalid={isWrong ? 'true' : undefined}
			aria-describedby="{id}-hint{isWrong ? ` ${id}-wrong` : ''}"
			oninput={(event) => {
				typed.set(key, event.currentTarget.value);
				wrong.delete(key);
				last = () => commit(row, side);
			}}
			onkeydown={(event) => {
				if (event.key === 'Enter') commit(row, side);
			}}
			onblur={({ currentTarget }) => {
				held ??= measures;
				commit(row, side);
				last = null;
				afterTap(() => {
					held = null;
					if (!wrong.has(key) && document.activeElement !== currentTarget) typed.delete(key);
				});
			}}
		/>
		<span id="{id}-hint" class="small muted hint">{hint}</span>
		{#if isWrong && !held}
			<p id="{id}-wrong" class="error small" role="alert">
				{side === 'height_cm' ? m.measure_invalid_ceiling() : m.measure_invalid()}
			</p>
		{/if}
	</div>
{/snippet}

{#snippet state(row: Row)}
	{#if row.measure?.unsaved}
		<span class="badge muted">{m.viewing_not_saved()}</span>
	{:else if row.done}
		<span class="badge">{row.done}</span>
	{/if}
{/snippet}

{#snippet removal(row: Row)}
	{#if row.measure}
		<button
			type="button"
			class="link"
			aria-label={row.label ? m.measure_remove_for({ room: row.label }) : undefined}
			onclick={(event) => remove(row, event.currentTarget)}
		>
			{m.measure_remove()}
		</button>
	{/if}
{/snippet}

{#snippet room(row: Row)}
	<li data-room={row.id.room}>
		<div class="line" tabindex="-1">
			<span>{row.label}</span>
			{@render state(row)}
		</div>
		<div class="fields">
			{#each roomSides as [side, title] (side)}
				{@render field(row, side, title, row.hints[side] ?? '')}
			{/each}
		</div>
		{#if row.doubt}
			<div class="warning doubt">
				<p class="small" role="alert">
					<strong>{row.label}: {offText(row.doubt)}</strong>
					{#if row.doubt.swapped}{m.measure_swapped()}{/if}
					{m.measure_waits()}
				</p>
				{#if row.doubt.swapped && row.measure}
					{@const { width_cm, length_cm } = row.measure}
					<button
						type="button"
						class="secondary"
						onclick={(event) =>
							answer(row, { width_cm: length_cm, length_cm: width_cm }, event.currentTarget)}
					>
						{m.measure_swap()}
					</button>
				{/if}
				<button
					type="button"
					class="secondary"
					aria-label={m.measure_confirm_for({ room: row.label })}
					onclick={(event) => answer(row, { confirmed: true }, event.currentTarget)}
				>
					{m.measure_confirm()}
				</button>
			</div>
		{/if}
		{@render removal(row)}
	</li>
{/snippet}

<svelte:window
	onpointerdowncapture={() => (isPressed = true)}
	onpointerupcapture={land}
	onpointercancelcapture={land}
/>

<div class="sheet" bind:this={part}>
	<p class="small muted how">
		{sheets.some(({ rows }) => rows.length > 0) ? m.measure_how() : m.measure_how_loose()}
	</p>
	{#each sheets as { plan, number, rows, next, scale } (plan.url)}
		<div class="plan">
			{#if plans.length > 1}<h3>{m.floor_plan_title_n({ n: number })}</h3>{/if}
			{#if rows.length > 0}
				<div role="status">
					{#if scale}<p>{scale}</p>{/if}
					{#if next}
						{@const words = { side: sideName(next.side), room: rows[next.room].label }}
						<p class="next">
							{next.why === 'scale' ? m.measure_next_scale(words) : m.measure_next_furniture(words)}
						</p>
					{/if}
				</div>
				<details>
					<summary>{m.measure_drawing_show()}</summary>
					<img src={plan.picture} alt={m.floor_plan_title()} />
				</details>
			{:else}
				<p>{m.measure_no_rooms()}</p>
			{/if}
			<a class="tap" href="{furnitureUrl}?plan={number}">
				{rows.some(({ measure }) => measure) ? m.measure_see() : m.measure_open_plan()}
			</a>
		</div>
		{#if rows.length > 0}
			<ul>
				{#each rows as row (row.id.room)}{@render room(row)}{/each}
			</ul>
		{/if}
	{:else}
		<div class="plan"><p>{m.measure_no_plan()}</p></div>
	{/each}
	{#if loose.length > 0}
		{#if plans.length > 0}<h3 class="other">{m.measure_other()}</h3>{/if}
		<ul>
			{#each loose as row (`${row.id.plan_url}\n${row.id.room}`)}{@render room(row)}{/each}
		</ul>
	{/if}
	<form class="add" onsubmit={addRoom}>
		<label for="{uid}-name">{m.measure_add()}</label>
		<div class="add-line">
			<input
				id="{uid}-name"
				type="text"
				autocomplete="off"
				maxlength={MAX_ROOM_NAME}
				bind:this={nameField}
				bind:value={name}
				oninput={() => (nameProblem = null)}
				aria-invalid={nameProblem ? 'true' : undefined}
				aria-describedby={nameProblem ? `${uid}-name-problem` : undefined}
			/>
			<button type="submit" class="secondary">{m.viewing_add()}</button>
		</div>
		{#if nameProblem}
			<p id="{uid}-name-problem" class="error small" role="alert">{nameProblem}</p>
		{/if}
	</form>
	<ul class="ceiling">
		<li>
			<div class="line"><span>{m.measure_ceiling()}</span>{@render state(ceiling)}</div>
			{@render field(
				ceiling,
				'height_cm',
				m.measure_ceiling(),
				ceiling.measure ? m.measure_ceiling_hint() : m.measure_by_guess()
			)}
		</li>
	</ul>
</div>

<style>
	.sheet {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	p {
		margin: 0;
	}

	.how,
	.plan,
	.other,
	.add {
		padding: 0.75rem;
	}

	.how {
		padding-bottom: 0;
	}

	.other {
		margin: 0;
		padding-bottom: 0;
	}

	.plan {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.25rem;
	}

	.plan h3 {
		margin: 0;
	}

	[role='status'] {
		display: grid;
		gap: 0.6rem;
	}

	.next {
		padding: 0.6rem 0.75rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
		font-weight: 700;
	}

	summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
	}

	/* The drawing's own paper, in dark schemes too. */
	img {
		display: block;
		max-width: 100%;
		max-height: 70vh;
		background: #fff;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--color-border);
	}

	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		margin: 0;
		padding: 0.6rem 0.75rem;
		border-bottom: 1px solid var(--color-border);
	}

	.ceiling li {
		border-bottom: 0;
	}

	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 0.75rem;
		/* The badge comes and goes without moving the fields under a thumb. */
		min-height: 1.75rem;
		width: 100%;
		font-family: var(--font-label);
		font-size: 1.05rem;
		font-weight: 700;
	}

	.line > span:first-child {
		overflow-wrap: anywhere;
	}

	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(8rem, 100%), 1fr));
		gap: 0.5rem 0.75rem;
		width: 100%;
	}

	.field {
		display: grid;
		align-content: start;
		gap: 0.15rem;
		min-width: 0;
	}

	.field label {
		margin: 0;
	}

	.field input {
		width: 100%;
		max-width: 12rem;
		min-height: 2.75rem;
		font-family: var(--font-carbon);
	}

	.ceiling label span[aria-hidden] {
		display: none;
	}

	.hint {
		min-height: 1.3em;
	}

	.hint:empty {
		display: none;
	}

	li .link {
		min-height: 2.75rem;
	}

	.doubt {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.9rem;
		width: 100%;
		margin-block: 0.5rem 0.25rem;
	}

	.doubt p {
		flex: 1 0 100%;
	}

	.doubt button {
		min-height: 2.75rem;
	}

	.add {
		display: grid;
		gap: 0.4rem;
		margin: 0;
	}

	.add-line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.add-line input {
		flex: 1 1 8rem;
		min-width: 0;
		min-height: 2.75rem;
	}
</style>
