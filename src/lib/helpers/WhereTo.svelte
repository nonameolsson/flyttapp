<script lang="ts">
	// What a link for helpers shows (spec 7.19): a box's number gives its room, large, and
	// below it the rooms with their boxes and furniture. Also the sender's preview.
	import {
		hasBoxes,
		sameRoom,
		whereTo,
		type HelperBox,
		type HelperPage
	} from '#lib/helper-link.ts';
	import { markLabel } from '#lib/moving-boxes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language } from '#lib/supabase/database.types.ts';

	let {
		shown,
		locale,
		old = '',
		number = $bindable('')
	}: {
		shown: HelperPage;
		/** The page's own, which need not be the app's. */
		locale: Language;
		/** Says that what is shown may be out of date; the page itself says it aloud. */
		old?: string;
		number?: string;
	} = $props();

	const options = $derived({ locale });
	const answer = $derived(whereTo(shown, number));
	/** The room is not on any sketch, so nothing lights up there. */
	const offSketch = $derived.by(() => {
		const name = answer?.room?.name;
		return name &&
			!shown.sketches.some(({ rooms }) => rooms.some((room) => sameRoom(room.name, name)))
			? name
			: null;
	});
	const marksOf = (box: HelperBox) =>
		(['fragile', 'heavy'] as const)
			.filter((mark) => box[mark])
			.map((mark) => markLabel[mark](locale));
	/** How long a room's longest word is: its name in the sketch is made to fit. */
	const longest = (name: string) => Math.max(4, ...name.split(/\s+/).map((word) => word.length));
	/** Smaller than this (px) a name in the sketch cannot be read: the letter stands alone,
	    or the name is broken where there is no letter. */
	const READABLE = 12;
	/** The lines round a room (px), which its name does not get. */
	const LINES = 3;
	let drawn = $state<number[]>([]);
	/** The size a room's name gets in the sketch, as the styles below work it out. */
	const nameSize = (width: number, height: number, name: string, tall: boolean) =>
		Math.min(
			((tall ? height : width) - LINES) * (0.92 / (longest(name) * 0.62)),
			tall ? (width - LINES) * 0.4 : (height - LINES) * 0.25
		);

	/** The answer as it is said aloud. */
	const spoken = $derived.by(() => {
		if (!answer) return '';
		if (!answer.number) return m.helpers_page_how({}, options);
		const box = { number: answer.number };
		if (answer.room && answer.box) {
			const { letter, name, tape } = answer.room;
			return [
				`${m.boxes_number(box, options)}: ${letter ? `${letter}, ` : ''}${name}`,
				tape,
				...marksOf(answer.box)
			]
				.filter(Boolean)
				.join('. ');
		}
		return answer.box
			? `${m.helpers_page_no_room(box, options)}. ${m.helpers_page_ask({}, options)}`
			: `${m.boxes_missing_number(box, options)}. ${m.helpers_page_missing({}, options)}`;
	});
	/** Said once the number is whole: "12" is not first answered as box 1. */
	const SETTLED_MS = 700;
	let said = $state('');
	$effect(() => {
		const text = spoken;
		const timer = setTimeout(() => (said = text), text ? SETTLED_MS : 0);
		return () => clearTimeout(timer);
	});
	const sketchLabel = (sketch: HelperPage['sketches'][number]) => {
		const here = sketch.rooms.find(({ name }) => sameRoom(name, answer?.room?.name ?? ''));
		return [
			m.helpers_page_sketch_label(
				{ rooms: sketch.rooms.map(({ name }) => name).join(', ') },
				options
			),
			...(sketch.front ? [m.helpers_page_sketch_front({ room: sketch.front.room }, options)] : []),
			...(here ? [m.helpers_page_sketch_here({ room: here.name }, options)] : [])
		].join('. ');
	};
</script>

{#snippet letter(text: string | null)}
	{#if text}<span class="room-letter">{text}</span>{/if}
{/snippet}

{#snippet boxes(list: HelperBox[])}
	<ul class="boxes">
		{#each list as box (box.number)}
			<li>
				<span class="visually-hidden">{m.boxes_number({ number: box.number }, options)}</span>
				<span class="number" aria-hidden="true">{box.number}</span>
				{#each marksOf(box) as mark (mark)}<span class="badge">{mark}</span>{/each}
			</li>
		{/each}
	</ul>
{/snippet}

<div class="where">
	{#if hasBoxes(shown)}
		<form
			role="search"
			onsubmit={(event) => {
				// The answer is already there: the key only puts the keyboard away.
				event.preventDefault();
				(document.activeElement as HTMLElement | null)?.blur();
			}}
		>
			<label for="helper-box">{m.helpers_page_number({}, options)}</label>
			<input
				id="helper-box"
				name="box"
				type="text"
				inputmode="numeric"
				autocomplete="off"
				enterkeyhint="done"
				maxlength="12"
				bind:value={number}
				onfocus={(event) => event.currentTarget.select()}
				onclick={(event) => event.currentTarget.select()}
			/>
		</form>
		<p class="visually-hidden" role="status">{said}</p>
		<div class="answer">
			{#if answer?.room && answer.box}
				{@const marks = marksOf(answer.box)}
				<p class="which">{m.boxes_number({ number: answer.box.number }, options)}</p>
				<p class="room">{@render letter(answer.room.letter)}{answer.room.name}</p>
				{#if answer.room.tape || marks.length > 0}
					<p class="tags">
						{#if answer.room.tape}<span>{answer.room.tape}</span>{/if}
						{#each marks as mark (mark)}<span class="badge">{mark}</span>{/each}
					</p>
				{/if}
			{:else if answer?.number}
				<p class="none">
					{answer.box
						? m.helpers_page_no_room({ number: answer.number }, options)
						: m.boxes_missing_number({ number: answer.number }, options)}
				</p>
				<p>{(answer.box ? m.helpers_page_ask : m.helpers_page_missing)({}, options)}</p>
			{:else if answer}
				<p>{m.helpers_page_how({}, options)}</p>
			{/if}
		</div>
	{:else}
		<p>{m.helpers_page_empty({}, options)}</p>
	{/if}
	{#if old}<p class="old">{old}</p>{/if}

	{#if shown.sketches.length > 0}
		<section>
			<h2>{m.helpers_page_sketch({}, options)}</h2>
			{#each shown.sketches as sketch, i (i)}
				<div
					class="sketch"
					role="img"
					aria-label={sketchLabel(sketch)}
					style:--ratio={sketch.ratio}
					bind:clientWidth={drawn[i]}
				>
					{#each sketch.rooms as room, at (at)}
						{@const [width, height] = [room.x2 - room.x1, room.y2 - room.y1]}
						{@const tall = height > width * sketch.ratio * 1.8}
						{@const across = drawn[i] ?? 0}
						{@const small =
							across > 0 &&
							nameSize(width * across, (height * across) / sketch.ratio, room.name, tall) <
								READABLE}
						{@const alone = small && room.letter !== null}
						<div
							class:here={sameRoom(room.name, answer?.room?.name ?? '')}
							class:tall={tall && !small}
							class:alone
							class:broken={small && !alone}
							style:left="{room.x1 * 100}%"
							style:top="{room.y1 * 100}%"
							style:width="{width * 100}%"
							style:height="{height * 100}%"
							style:--letters={longest(room.name)}
						>
							<span>
								{#if room.letter}<b>{room.letter}</b>{/if}
								{#if !alone}{room.name}{/if}
							</span>
						</div>
					{/each}
					{#if sketch.front}
						<svg
							class="front {sketch.front.to}"
							viewBox="0 0 24 24"
							style:left="{sketch.front.x * 100}%"
							style:top="{sketch.front.y * 100}%"
						>
							<path d="M3 4h18l-9 17z" />
						</svg>
					{/if}
				</div>
			{/each}
			{#if offSketch}<p>{m.helpers_page_sketch_off({ room: offSketch }, options)}</p>{/if}
			<p class="muted small">
				{shown.sketches.some(({ front }) => front)
					? m.helpers_page_sketch_note_front({}, options)
					: m.helpers_page_sketch_note({}, options)}
			</p>
		</section>
	{/if}

	{#if shown.furniture.length > 0}
		<section>
			<h2>{m.helpers_page_furniture_title({}, options)}</h2>
			<ul class="furniture">
				{#each shown.furniture as { name, count, room } (`${name} ${room.name}`)}
					<li>
						<span>
							{count > 1 ? `${name} (${count})` : name}
						</span>
						<span class="goes">{@render letter(room.letter)}{room.name}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if hasBoxes(shown)}
		<section>
			<h2>{m.helpers_page_rooms({}, options)}</h2>
			{#each shown.rooms.filter(({ boxes }) => boxes.length > 0) as room (room.name)}
				<div class="one">
					<h3>{@render letter(room.letter)}{room.name}</h3>
					{#if room.tape}<p class="small">{room.tape}</p>{/if}
					{@render boxes(room.boxes)}
				</div>
			{/each}
			{#if shown.loose.length > 0}
				<div class="one">
					<h3>{m.helpers_page_loose({}, options)}</h3>
					{@render boxes(shown.loose)}
				</div>
			{/if}
		</section>
	{/if}
</div>

<style>
	.where,
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		overflow-wrap: anywhere;
	}

	.where {
		gap: 1rem;
	}

	.where > section {
		margin-top: 0.5rem;
	}

	p,
	h2,
	h3,
	form {
		margin: 0;
	}

	form {
		display: grid;
		gap: 0.3rem;
	}

	input {
		width: 100%;
		min-height: 4rem;
		font-family: var(--font-carbon);
		/* Over the app's own rule for fields on touch screens. */
		font-size: 2.2rem !important;
		font-weight: 700;
	}

	/* As high as an answer, so that what is below it stays where it is. */
	.answer {
		display: grid;
		align-content: start;
		gap: 0.3rem;
		min-height: 7.5rem;
	}

	/* Large enough to see that the number is not whole yet. */
	.answer .which {
		font-size: 1.35rem;
		font-weight: 700;
		line-height: 1.2;
	}

	.answer .room {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.6rem;
		font-size: clamp(2rem, 10vw, 2.8rem);
		font-weight: 700;
		line-height: 1.15;
	}

	.answer .room-letter {
		margin: 0;
	}

	.old {
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		font-weight: 700;
	}

	.answer .none {
		font-size: 1.4rem;
		font-weight: 700;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem 0.6rem;
	}

	.badge {
		color: var(--color-text);
	}

	.sketch {
		position: relative;
		width: 100%;
		/* A tall home does not fill the screen. */
		max-width: calc(26rem * var(--ratio));
		aspect-ratio: var(--ratio);
	}

	.sketch > div {
		position: absolute;
		display: grid;
		place-items: center;
		overflow: hidden;
		container-type: size;
		background: var(--color-surface);
		border: 1.5px solid var(--color-keyline);
	}

	.sketch .here {
		z-index: 1;
		background: var(--color-text);
		color: var(--color-surface);
	}

	/* Points in through the front door, from outside the wall. */
	.front {
		position: absolute;
		z-index: 2;
		width: 1.5rem;
		height: 1.5rem;
		translate: -50% -50%;
		fill: var(--color-action);
		stroke: var(--color-surface);
		stroke-width: 2;
		stroke-linejoin: round;
	}

	.front.up {
		rotate: 180deg;
	}

	.front.left {
		rotate: 90deg;
	}

	.front.right {
		rotate: -90deg;
	}

	/* High contrast mode takes the backgrounds away. */
	@media (forced-colors: active) {
		.sketch .here {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}

	.sketch span {
		/* The longest word fits across the room, and a letter and two lines fit in its height,
		   also with large text. */
		font-size: clamp(7px, min(92cqi / (var(--letters) * 0.62), 25cqb), 1rem);
		line-height: 1.15;
		text-align: center;
		overflow-wrap: normal;
	}

	.sketch b {
		display: block;
		font-size: 1.3em;
	}

	/* A narrow hall is named along its length. */
	.sketch .tall span {
		writing-mode: vertical-rl;
		font-size: clamp(7px, min(92cqb / (var(--letters) * 0.62), 40cqi), 1rem);
	}

	.sketch .alone span {
		font-size: min(60cqi, 60cqb, 1.2rem);
	}

	.sketch .broken span {
		max-width: 100%;
		font-size: clamp(10px, 30cqb, 12px);
		hyphens: auto;
		overflow-wrap: anywhere;
	}

	.one {
		display: grid;
		gap: 0.4rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	.boxes {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.4rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.boxes li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.2rem 0.4rem;
		margin: 0;
	}

	.furniture {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.furniture li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.2rem 1rem;
		margin: 0;
		padding-block: 0.5rem;
		border-top: 1px solid var(--color-border);
	}

	.goes {
		font-weight: 700;
	}

	.number {
		font-family: var(--font-carbon);
		font-size: 1.35rem;
		font-weight: 700;
	}
</style>
