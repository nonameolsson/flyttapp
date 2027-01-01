<script lang="ts">
	// "Mät" on the viewing page (issue #346, spec 7.15, 7.21): a few real lengths, with the
	// drawing's own beside them. The page's queue saves them; plan-measure.ts says what they
	// make of the drawing.
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { doorKey, MAX_ROOM_NAME, roomCm, type Point, type Room } from '#lib/furniture.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		correctPlan,
		isDoor,
		MEASURED_SIDES,
		measuredCm,
		measuredText,
		measureKey,
		measureKeys,
		measureNext,
		measuresOf,
		okOf,
		percentLonger,
		pointOf,
		roomLabels,
		typedUnit,
		type Doubt,
		type Measure,
		type MeasureChange,
		type MeasuredSide,
		type Next,
		type OtherMeasure
	} from '#lib/plan-measure.ts';
	import { doorsToMeasure } from '#lib/plan-doors.ts';
	import { DOOR_M } from '#lib/plan-model.ts';
	import type { MeasuredPlan } from '#lib/server/plan-measures.ts';
	import RoomPicture from './RoomPicture.svelte';
	import { textProblem } from '#lib/viewing.ts';

	type Shown = Measure & { unsaved: boolean; theirs?: OtherMeasure };

	let {
		listing,
		plans,
		measures,
		named,
		who,
		stamp,
		onmeasure,
		onremove,
		onsettle,
		onroom,
		invalid = $bindable(false),
		asked = $bindable([]),
		isAskedSeen = $bindable(false)
	}: {
		listing: string;
		plans: MeasuredPlan[];
		/** In the order they were taken, with what is not saved yet. */
		measures: Shown[];
		/** Rooms on no drawing that a member has added, measured or not. */
		named: string[];
		who: (member: string | null) => string;
		/** Who measured, and when, in a few words. */
		stamp: (by: string | null, at: string) => string;
		onmeasure: (change: MeasureChange) => void;
		/** Takes a room's numbers away; the page can bring them back. */
		onremove: (measure: Measure) => void;
		/** Whose number is right, when both measured the same wall. */
		onsettle: (key: string, keep: 'mine' | 'theirs') => void;
		onroom: (room: string, keep: boolean) => void;
		/** Something typed here is no length, and so is not saved. */
		invalid?: boolean;
		/** The rooms whose measurements wait for a yes. */
		asked?: string[];
		/** One of those questions is on the screen. */
		isAskedSeen?: boolean;
	} = $props();

	type Row = {
		/** The room it is saved under; empty for the whole home. */
		id: Pick<Measure, 'plan_url' | 'room' | 'x' | 'y'>;
		label: string;
		measure: Shown | null;
		/** What stands under each side: the drawing's own length, or the one that follows from others. */
		hints: Partial<Record<MeasuredSide, string>>;
		done: string;
		doubt: Doubt | null;
		/** On no drawing, so a member can take it off the list. */
		own: boolean;
		drawn: { picture: string; mirrored: boolean; ratio: number; room: Room; door?: Point } | null;
	};

	/** Each drawing's width over its height: from its reading, so that the page is whole from the
	    start, or else once it has loaded. */
	const ratios = new SvelteMap(
		untrack(() => plans).flatMap(({ url, ratio }): [string, number][] =>
			ratio ? [[url, ratio]] : []
		)
	);
	$effect(() => {
		for (const { url, picture, rooms } of untrack(() => plans)) {
			if (rooms.length === 0 || untrack(() => ratios.has(url))) continue;
			const image = new Image();
			image.onload = () => ratios.set(url, image.naturalWidth / image.naturalHeight);
			image.src = picture;
		}
	});

	const metres = (cm: number, digits = 2) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: digits, useGrouping: false });

	/** "3,42 m", in one piece. */
	const long = (cm: number | null | undefined, side: MeasuredSide) => {
		if (typeof cm !== 'number') return m.measure_none();
		return side === 'door_cm' ? `${cm}\u00a0cm` : `${metres(cm)}\u00a0m`;
	};
	/** As it stands in its field: a door in centimetres, as on the page with the furniture. */
	const written = (cm: number, side: MeasuredSide) =>
		side === 'door_cm' ? String(cm) : metres(cm);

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
	/** The part of the drawing that shows where a door is: two fifths of the home around it. */
	const aroundDoor = ({ x, y }: Point, rooms: Room[], ratio: number): Room => {
		const wide = Math.max(...rooms.map(({ x2 }) => x2)) - Math.min(...rooms.map(({ x1 }) => x1));
		const high = Math.max(...rooms.map(({ y2 }) => y2)) - Math.min(...rooms.map(({ y1 }) => y1));
		const half = 0.2 * Math.max(wide * ratio, high);
		return { name: '', x1: x - half / ratio, x2: x + half / ratio, y1: y - half, y2: y + half };
	};
	/** The plans whose doors are shown; a question about one unfolds them. */
	const unfolded = new SvelteSet<string>();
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
				doubt: fit?.doubts[at] ?? null,
				own: false,
				drawn: ratio ? { picture: plan.picture, mirrored: plan.mirrored, ratio, room } : null
			}));
			const next = fit && ratio ? measureNext(fit, pieces, ratio) : null;
			const scale = fit?.byMeasure ? scaleText(percentLonger(fit)) : '';
			const doors = !ratio
				? []
				: doorsToMeasure(
						fit?.rooms ?? rooms,
						plan.doors,
						plan.front,
						fit?.drawingCm ?? null,
						ratio,
						plan.wardrobes
					).map(({ at, name }): Row => {
						const measure = own.find((one) => isDoor(one) && doorKey(at) === `${one.x} ${one.y}`);
						const isMeasured = typeof measure?.door_cm === 'number';
						return {
							id: { plan_url: plan.url, room: '', ...at },
							label: name,
							measure: measure ?? null,
							hints: isMeasured
								? {}
								: { door_cm: m.measure_door_guess({ cm: Math.round(DOOR_M * 100) }) },
							done: isMeasured ? m.measure_done() : '',
							doubt: null,
							own: false,
							drawn: {
								picture: plan.picture,
								mirrored: plan.mirrored,
								ratio,
								room: aroundDoor(at, rooms, ratio),
								door: at
							}
						};
					});
			return { plan, number: i + 1, rows, next, scale, loose, doors };
		})
	);
	type Sheet = (typeof sheets)[number];
	$effect(() => {
		const asks = sheets.filter(({ doors }) => doors.some(({ measure }) => measure?.theirs));
		untrack(() => asks.forEach(({ plan }) => unfolded.add(plan.url)));
	});

	const keyOf = (row: Row) => measureKey(row.id);
	const tipText = (next: Next, rows: Row[]) => {
		if (next.why === 'enough') return m.measure_enough();
		const room = rows[next.room].label;
		if (next.why === 'answer') return m.measure_next_answer({ room });
		const side = next.side === 'width_cm' ? m.measure_side_width() : m.measure_side_length();
		return next.why === 'scale'
			? m.measure_next_scale({ side, room })
			: m.measure_next_furniture({ side, room });
	};
	/** The side that is worth measuring next, when this row has it. */
	const wantedIn = ({ next, rows }: Sheet, row: Row) =>
		next && 'side' in next && rows[next.room] === row ? next.side : null;
	$effect(() => {
		asked = sheets.flatMap(({ rows }) => rows.filter(({ doubt }) => doubt)).map(keyOf);
	});

	/** Rooms on no drawing, and those a member has taken off it since. */
	const plain = (measure: Shown): Row => {
		const { plan_url, room, x, y } = measure;
		return {
			id: { plan_url, room, x, y },
			label: room,
			measure,
			hints: {},
			done: '',
			doubt: null,
			own: true,
			drawn: null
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
				doubt: null,
				own: true,
				drawn: null
			}))
		];
	});
	const ceiling = $derived<Row>({
		id: { plan_url: '', room: '', x: null, y: null },
		label: '',
		measure: current.find((one) => one.room === '' && !isDoor(one)) ?? null,
		hints: {},
		done: '',
		doubt: null,
		own: false,
		drawn: null
	});

	const fieldOf = (row: Row, side: MeasuredSide) => `${keyOf(row)}\n${side}`;
	/** What stands in a field that is being typed in, or that holds no length. */
	const typed = new SvelteMap<string, string>();
	/** The saved length that stood in the field when the typing began. */
	const seen = new SvelteMap<string, number | null>();
	/** The field with the cursor in it, and the room that was last measured. */
	let inField = $state<string | null>(null);
	let workedOn = $state<string | null>(null);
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
		const { measure } = row;
		if (cm === (measure?.[side] ?? null)) return;
		workedOn = keyOf(row);
		// Still in the list when its last number is taken back.
		if (row.own) onroom(row.id.room, true);
		const isLast =
			cm === null && MEASURED_SIDES.every((other) => other === side || !measure?.[other]);
		// The room's only number: it can be brought back, as from the button.
		if (measure && isLast) return onremove(measure);
		onmeasure({
			...row.id,
			[side]: cm,
			...(side === 'width_cm' || side === 'length_cm' ? { [okOf[side]]: false } : {}),
			was: { [side]: seen.get(field) ?? null }
		});
	}

	/** Changes the list without moving what the member looks at, however much opens above it. */
	async function inPlace(from: HTMLElement, change: () => void) {
		const now = document.activeElement;
		const still = now instanceof HTMLElement && part?.contains(now) ? now : from;
		const top = still.getBoundingClientRect().top;
		change();
		await tick();
		if (!still.isConnected) return;
		scrollBy({ top: still.getBoundingClientRect().top - top, behavior: 'instant' });
		if (still !== document.activeElement) return;
		// The bar may have grown over the field: it says so when a number cannot be saved.
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				const covered = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom);
				const below = still.getBoundingClientRect().bottom - (innerHeight - (covered || 0));
				if (below > 0) scrollBy({ top: below, behavior: 'instant' });
			})
		);
	}

	/** The questions on the screen, above where the bar's own message would be. */
	const inSight = new SvelteSet<Element>();
	$effect(() => {
		isAskedSeen = inSight.size > 0;
	});
	function watch(question: HTMLElement) {
		const observer = new IntersectionObserver(
			([entry]) => (entry.isIntersecting ? inSight.add(question) : inSight.delete(question)),
			{ rootMargin: '-90px 0px -120px' }
		);
		observer.observe(question);
		return () => {
			observer.disconnect();
			inSight.delete(question);
		};
	}

	const itemOf = (key: string) =>
		part?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`) ?? null;

	/** Goes to a room, at its question if it has one: from the page's bar and its undo. */
	export function show(key: string) {
		const item = itemOf(key);
		const folded = item?.closest('details');
		if (folded) folded.open = true;
		item?.scrollIntoView({ block: 'center', behavior: 'instant' });
		const target =
			item?.querySelector<HTMLElement>('.doubt button') ??
			item?.querySelector<HTMLElement>('.line');
		target?.focus({ preventScroll: true });
	}

	/** To the length that is asked about, all of it marked, so that typing replaces it. */
	function change(row: Row) {
		const side = row.doubt?.side ?? 'width_cm';
		const input = itemOf(keyOf(row))?.querySelector<HTMLInputElement>(`[data-side="${side}"]`);
		input?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
		input?.focus({ preventScroll: true });
		input?.select();
	}

	/** To the field that the tip names; within the tap, or an iPhone opens no keyboard. */
	function follow({ next, rows }: Sheet) {
		if (!next || next.why === 'enough') return;
		const key = keyOf(rows[next.room]);
		if (next.why === 'answer') return show(key);
		const field = itemOf(key)?.querySelector<HTMLElement>(`[data-side="${next.side}"]`);
		field?.scrollIntoView({ block: 'center', behavior: 'instant' });
		field?.focus({ preventScroll: true });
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
		held = null;
		for (const side of MEASURED_SIDES) {
			typed.delete(fieldOf(row, side));
			wrong.delete(fieldOf(row, side));
		}
		if (row.own) onroom(row.id.room, false);
		const item = from.closest('li');
		if (row.measure) onremove(row.measure);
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
		onroom(room, true);
		name = '';
		void tick().then(() =>
			part?.querySelector<HTMLElement>(`[data-room="${CSS.escape(room)}"] input`)?.focus()
		);
	}

	const doubtText = (row: Row, { side, cm, expected, by }: Doubt) => {
		if (by === 'other_side') return m.measure_odd_shape({ room: row.label });
		const words = {
			room: row.label,
			typed: metres(cm),
			side: side === 'width_cm' ? m.measure_as_width() : m.measure_as_length(),
			expected: metres(expected, 1)
		};
		return by === 'line' ? m.measure_odd_plan(words) : m.measure_odd_yours(words);
	};
	/** One number that is likely to be the room's other side. */
	const turnedOf = ({ measure, doubt }: Row) =>
		doubt?.swapped && !(measure?.width_cm && measure.length_cm) ? doubt.side : null;
	const isOdd = { width_ok: false, length_ok: false };
	const yes = ({ measure }: Row) => ({
		...(measure?.width_cm ? { width_ok: true } : {}),
		...(measure?.length_cm ? { length_ok: true } : {})
	});
	const sizes = (lengths: Partial<Record<MeasuredSide, number | null>>, of = lengths) =>
		MEASURED_SIDES.filter((side) => of[side] !== undefined)
			.map((side) => long(lengths[side], side))
			.join(' × ');
	const heading = $derived(plans.length > 1 ? 'h4' : 'h3');
	const furnitureUrl = $derived(resolve('/(app)/listings/[id]/furniture', { id: listing }));
	const roomSides = [
		['width_cm', m.measure_width(), 'length_cm'],
		['length_cm', m.measure_length(), undefined]
	] as const;
	const uid = $props.id();
</script>

{#snippet field(
	row: Row,
	side: MeasuredSide,
	title: string,
	hint: string,
	isWanted: boolean,
	next?: MeasuredSide
)}
	{@const key = fieldOf(row, side)}
	{@const id = `${uid}-${side}-${keyOf(row)}`.replace(/\s/g, '_')}
	{@const saved = row.measure?.[side] ?? null}
	{@const value = typed.get(key) ?? (saved === null ? '' : written(saved, side))}
	{@const isWrong = wrong.has(key)}
	<div class="field" class:wanted={isWanted}>
		<label for={id}>
			<span aria-hidden="true">{title}</span>
			<span class="visually-hidden">
				{row.label ? m.measure_label({ side: title, room: row.label }) : title}
			</span>
			{#if row.drawn && !row.drawn.door}
				<svg class="way" class:up={side === 'length_cm'} viewBox="0 0 16 16" aria-hidden="true">
					<path d="M4 5L1 8L4 11M1 8H15M12 5L15 8L12 11" />
				</svg>
			{/if}
		</label>
		<span class="length">
			<input
				{id}
				data-side={side}
				type="text"
				inputmode="decimal"
				autocomplete="off"
				enterkeyhint={next ? 'next' : 'done'}
				{value}
				aria-invalid={isWrong ? 'true' : undefined}
				aria-describedby="{id}-hint{isWrong ? ` ${id}-wrong` : ''}"
				onfocus={() => (inField = key)}
				oninput={(event) => {
					if (!typed.has(key)) seen.set(key, saved);
					typed.set(key, event.currentTarget.value);
					wrong.delete(key);
					last = () => commit(row, side);
				}}
				onkeydown={(event) => {
					if (event.key !== 'Enter' || event.isComposing) return;
					event.preventDefault();
					// Leaving the field saves it.
					const beside = event.currentTarget
						.closest('li')
						?.querySelector<HTMLElement>(`[data-side="${next}"]`);
					if (beside) beside.focus();
					else event.currentTarget.blur();
				}}
				onblur={({ currentTarget }) => {
					inField = null;
					held ??= measures;
					commit(row, side);
					last = null;
					afterTap(() => {
						void inPlace(currentTarget, () => {
							held = null;
							if (!wrong.has(key) && document.activeElement !== currentTarget) typed.delete(key);
						});
					});
				}}
			/>
			<span class="unit muted" aria-hidden="true">
				{value.trim() === '' && side === 'door_cm' ? 'cm' : typedUnit(value)}
			</span>
		</span>
		<span id="{id}-hint" class="small muted hint">{hint}</span>
		{#if isWrong && !held}
			<p id="{id}-wrong" class="error small" role="alert">
				{side === 'height_cm'
					? m.measure_invalid_ceiling()
					: side === 'door_cm'
						? m.measure_invalid_door()
						: m.measure_invalid()}
			</p>
		{/if}
	</div>
{/snippet}

{#snippet state(row: Row, wanted: MeasuredSide | null)}
	{#if row.measure?.unsaved}
		<span class="badge muted">{m.viewing_not_saved()}</span>
	{:else if row.done}
		<span class="badge">{row.done}</span>
	{:else if wanted}
		<span class="small">
			{wanted === 'width_cm' ? m.measure_wanted_width() : m.measure_wanted_length()}
		</span>
	{/if}
{/snippet}

<!-- Both measured the same wall: neither number goes without a member saying so. -->
{#snippet settle(row: Row)}
	{#if row.measure?.theirs}
		{@const { by, lengths } = row.measure.theirs}
		{@const theirs = sizes(lengths)}
		{@const mine = sizes(row.measure, lengths)}
		<div class="warning doubt">
			<p class="small" role="alert">
				<strong>
					{(isDoor(row.id) ? m.measure_theirs_door : m.measure_theirs)({
						who: who(by),
						theirs,
						mine
					})}
				</strong>
			</p>
			{#each [['theirs', theirs], ['mine', mine]] as const as [keep, size] (keep)}
				<button
					type="button"
					class="secondary"
					onclick={(event) => {
						held = null;
						onsettle(keyOf(row), keep);
						void toName(event.currentTarget.closest('li'));
					}}
				>
					{m.measure_use({ size })}
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

{#snippet foot(row: Row)}
	{#if row.measure || row.own}
		<div class="foot">
			<button
				type="button"
				class="link"
				aria-label={!row.label
					? undefined
					: isDoor(row.id)
						? m.measure_remove_door_for({ door: row.label })
						: row.measure
							? m.measure_remove_for({ room: row.label })
							: m.measure_remove_room_for({ room: row.label })}
				onclick={(event) => remove(row, event.currentTarget)}
			>
				{isDoor(row.id)
					? m.measure_remove_door()
					: row.measure
						? m.measure_remove()
						: m.measure_remove_room()}
			</button>
			{#if row.measure?.updated_at && !row.measure.unsaved}
				<span class="small muted">
					{stamp(row.measure.updated_by ?? null, row.measure.updated_at)}
				</span>
			{/if}
		</div>
	{/if}
{/snippet}

<!-- What the last number did to the home, and what is worth doing next. -->
{#snippet advice(sheet: Sheet, from = -1)}
	{#if sheet.scale}<p>{sheet.scale}</p>{/if}
	{#if sheet.next?.why === 'enough'}
		<p>{tipText(sheet.next, sheet.rows)}</p>
	{:else if sheet.next && (sheet.next.why !== 'answer' || sheet.next.room !== from)}
		<!-- A question is asked where it is; the tip only leads there from another room. -->
		<button type="button" class="next" onclick={() => follow(sheet)}>
			<span>{tipText(sheet.next, sheet.rows)}</span>
			<svg class:back={sheet.next.room <= from} viewBox="0 0 16 16" aria-hidden="true">
				<path d="M8 2V14M3 9L8 14L13 9" />
			</svg>
		</button>
	{/if}
{/snippet}

{#snippet room(row: Row, sheet?: Sheet)}
	{@const wanted = sheet ? wantedIn(sheet, row) : null}
	{@const typing = roomSides.find(([side]) => fieldOf(row, side) === inField)?.[0] ?? null}
	{@const turned = turnedOf(row)}
	<li data-room={row.id.room} data-key={keyOf(row)}>
		<div class="line" tabindex="-1">
			<svelte:element this={heading}>{row.label}</svelte:element>
			{@render state(row, wanted)}
		</div>
		<div class="body">
			{#if row.drawn}
				<RoomPicture {...row.drawn} active={typing ?? wanted} />
			{:else if sheet}
				<div class="picture-waits"></div>
			{/if}
			<div class="fields">
				{#each roomSides as [side, title, next] (side)}
					{@render field(row, side, title, row.hints[side] ?? '', wanted === side, next)}
				{/each}
			</div>
		</div>
		{@render settle(row)}
		{#if row.doubt && !row.measure?.theirs}
			<div class="warning doubt" {@attach watch}>
				<p class="small" role="alert">
					<strong>{doubtText(row, row.doubt)}</strong>
					{#if turned}
						{turned === 'width_cm' ? m.measure_maybe_length() : m.measure_maybe_width()}
					{:else if row.doubt.swapped}
						{m.measure_swapped()}
					{/if}
					{m.measure_waits()}
				</p>
				{#if row.doubt.swapped && row.measure}
					{@const { width_cm, length_cm } = row.measure}
					<button
						type="button"
						class="secondary"
						onclick={(event) =>
							answer(
								row,
								{ width_cm: length_cm, length_cm: width_cm, ...isOdd },
								event.currentTarget
							)}
					>
						{turned === 'width_cm'
							? m.measure_is_length()
							: turned
								? m.measure_is_width()
								: m.measure_swap()}
					</button>
				{/if}
				<button
					type="button"
					class="secondary"
					aria-label={m.measure_confirm_for({ room: row.label })}
					onclick={(event) => answer(row, yes(row), event.currentTarget)}
				>
					{m.measure_confirm()}
				</button>
				<button type="button" class="link" onclick={() => change(row)}>
					{m.measure_change()}
				</button>
			</div>
		{/if}
		{@render foot(row)}
		{#if sheet && workedOn === keyOf(row) && (sheet.scale || sheet.next?.why !== 'scale')}
			<div class="advice">{@render advice(sheet, sheet.rows.indexOf(row))}</div>
		{/if}
	</li>
{/snippet}

{#snippet door(row: Row)}
	<li data-key={keyOf(row)}>
		<div class="line" tabindex="-1">
			<svelte:element this={heading}>{row.label}</svelte:element>
			{@render state(row, null)}
		</div>
		<div class="body">
			{#if row.drawn}<RoomPicture {...row.drawn} active={null} />{/if}
			<div class="fields">
				{@render field(row, 'door_cm', m.measure_width(), row.hints.door_cm ?? '', false)}
			</div>
		</div>
		{@render settle(row)}
		{@render foot(row)}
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
	{#each sheets as sheet (sheet.plan.url)}
		{@const { plan, number, rows, next, scale, doors } = sheet}
		<div class="plan">
			{#if plans.length > 1}<h3>{m.floor_plan_title_n({ n: number })}</h3>{/if}
			{#if rows.length > 0}
				<p class="visually-hidden" role="status">
					{scale}
					{next ? tipText(next, rows) : ''}
				</p>
				{#if !ratios.has(plan.url) && workedOn === null}
					<!-- The tip needs the drawing's shape, which comes with the picture: its room is kept,
					     so that no field moves from under a thumb. -->
					<div class="next waits" aria-hidden="true">
						<span>
							{m.measure_next_scale({ side: m.measure_side_length(), room: rows[0].label })}
						</span>
						<svg viewBox="0 0 16 16"></svg>
					</div>
				{/if}
				<!-- Beside the room once one is measured, where the member is. -->
				{#if !rows.some((row) => keyOf(row) === workedOn && (scale || next?.why !== 'scale'))}
					{@render advice(sheet)}
				{/if}
				<details>
					<summary>{m.measure_drawing_show()}</summary>
					<img class:mirrored={plan.mirrored} src={plan.picture} alt={m.floor_plan_title()} />
				</details>
			{:else}
				<p>{m.measure_no_rooms()}</p>
				<a class="tap" href="{furnitureUrl}?plan={number}">{m.measure_open_plan()}</a>
			{/if}
		</div>
		{#if rows.length > 0}
			<ul>
				{#each rows as row (row.id.room)}{@render room(row, sheet)}{/each}
			</ul>
			{#if doors.length > 0}
				<details
					class="doors"
					bind:open={
						() => unfolded.has(plan.url),
						(open) => void (open ? unfolded.add(plan.url) : unfolded.delete(plan.url))
					}
				>
					<summary>
						<span class="title">{m.measure_doors()}</span>
						<span class="small muted">
							{m.measure_doors_count({
								done: doors.filter(({ done }) => done).length,
								total: doors.length
							})}
						</span>
					</summary>
					<p class="small muted">{m.measure_doors_hint()}</p>
					<ul>
						{#each doors as row (keyOf(row))}{@render door(row)}{/each}
					</ul>
				</details>
			{/if}
			<p class="furnish">
				<a class="tap" href="{furnitureUrl}?plan={number}">{m.measure_furnish()}</a>
			</p>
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
		<li data-key={keyOf(ceiling)}>
			<div class="line" tabindex="-1">
				<svelte:element this={heading}>{m.measure_ceiling()}</svelte:element>
				{@render state(ceiling, null)}
			</div>
			{@render field(
				ceiling,
				'height_cm',
				m.measure_ceiling(),
				ceiling.measure ? m.measure_ceiling_hint() : m.measure_by_guess(),
				false
			)}
			{@render settle(ceiling)}
			{@render foot(ceiling)}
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

	.next {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		width: 100%;
		min-height: 2.75rem;
		padding: 0.6rem 0.75rem;
		border: 1px dashed var(--color-keyline);
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 700;
		letter-spacing: 0;
		text-align: left;
		text-transform: none;
	}

	.waits {
		visibility: hidden;
	}

	img.mirrored {
		transform: scaleX(-1);
	}

	/* As large as the room's picture (RoomPicture.svelte). */
	.picture-waits {
		flex: none;
		width: min(5.5rem, 100%);
		aspect-ratio: 1;
	}

	.next svg.back {
		transform: rotate(180deg);
	}

	.next svg,
	.way {
		flex: none;
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
	}

	.advice {
		display: grid;
		gap: 0.6rem;
		width: 100%;
		margin-top: 0.4rem;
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

	/* The list keeps the member's place itself (inPlace). */
	.sheet {
		overflow-anchor: none;
	}

	.doors summary {
		flex-wrap: wrap;
		gap: 0 0.75rem;
		padding-inline: 0.75rem;
	}

	.doors .title {
		font-family: var(--font-label);
		font-size: 1.05rem;
		font-weight: 700;
	}

	.doors > p {
		padding: 0 0.75rem 0.6rem;
	}

	.furnish {
		padding: 0.75rem;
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

	.line > :global(:is(h3, h4)) {
		margin: 0;
		overflow-wrap: anywhere;
		font: inherit;
		letter-spacing: inherit;
		text-transform: none;
	}

	.body {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.5rem 0.75rem;
		width: 100%;
	}

	.fields {
		display: grid;
		flex: 1 1 11rem;
		grid-template-columns: repeat(auto-fit, minmax(min(6rem, 100%), 1fr));
		gap: 0.5rem 0.75rem;
		min-width: 0;
	}

	.field {
		display: grid;
		align-content: start;
		gap: 0.15rem;
		min-width: 0;
	}

	.field label {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		margin: 0;
	}

	.way.up {
		transform: rotate(90deg);
	}

	.length {
		position: relative;
		max-width: 12rem;
	}

	.unit {
		position: absolute;
		top: 50%;
		right: 0.6rem;
		transform: translateY(-50%);
		font-family: var(--font-carbon);
		pointer-events: none;
	}

	.wanted input {
		border-width: 2px;
		border-style: dashed;
	}

	.field input {
		width: 100%;
		padding-right: 2.2rem;
		min-height: 2.75rem;
		font-family: var(--font-carbon);
	}

	.ceiling label span[aria-hidden] {
		display: none;
	}

	/* Two lines for all, so that every room is equally high. */
	.hint {
		min-height: 2.6em;
		line-height: 1.3;
	}

	.hint:empty {
		display: none;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 0.75rem;
		width: 100%;
	}

	.foot .link {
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
