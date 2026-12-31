<script lang="ts">
	import { resolve } from '$app/paths';
	import { armAt, cornerPath, isCornerSofa } from '#lib/corner-sofa.ts';
	import { reach, roomAt } from '#lib/furniture.ts';
	import type { PlanToCompare, ScaledPlan } from '#lib/listings/compare-plans.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { around, inside, placeLabels, type Label, type Patch } from '#lib/plan-labels.ts';
	import { measuredText, sizeText } from '#lib/plan-measure.ts';
	import { hasBack, isRug } from '#lib/plan-model.ts';
	import ClearedPlan from '../../listings/[id]/furniture/ClearedPlan.svelte';

	/**
	 * A home's drawing with the household's furniture on it, only to look at (issue #345, spec
	 * 7.21). Its width is a share of what the largest drawing beside it needs, so that a
	 * centimetre is as long in all of them. The table under it says the same in words.
	 */
	let {
		home,
		name,
		plan,
		scaled,
		frame,
		onratio,
		onfailed
	}: {
		home: string;
		name: string;
		plan: PlanToCompare;
		/** Null while its shape or scale is not known: then the whole drawing is shown. */
		scaled: ScaledPlan | null;
		/** What the largest of the drawings needs. */
		frame: { widthCm: number; heightCm: number } | null;
		/** The drawing's shape, once it has loaded. */
		onratio: (ratio: number) => void;
		onfailed: () => void;
	} = $props();

	let failed = $state(false);
	let wide = $state(0);

	function missing() {
		failed = true;
		onfailed();
	}

	/** Reads the drawing's shape, also when it had loaded before the page woke up. */
	function shape(photo: HTMLImageElement) {
		const read = () => {
			if (photo.naturalWidth > 0) onratio(photo.naturalWidth / photo.naturalHeight);
			else missing();
		};
		if (photo.complete) read();
		photo.addEventListener('load', read);
		return () => photo.removeEventListener('load', read);
	}

	const clearedSrc = $derived(
		`${resolve('/(app)/listings/[id]/plan-picture', { id: home })}?${new URLSearchParams({ plan: plan.url })}`
	);

	/** Rugs lie under the rest. */
	const pieces = $derived(
		(scaled?.pieces ?? []).toSorted(
			(a, b) => Number(isRug(b.piece.name)) - Number(isRug(a.piece.name))
		)
	);

	/** Names and sizes that have room, in pixels on the drawing. */
	const labels = $derived.by(() => {
		if (!scaled || !wide) return [];
		const { drawingCm, ratio, part, rooms, measured } = scaled;
		const px = wide / scaled.widthCm;
		const text = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
		const high = 15 * text;
		const widthOf = (words: string) => words.length * 6.8 * text + 8;
		const patch = (box: Patch): Patch => ({
			x1: (box.x1 - part.x1) * drawingCm * px,
			x2: (box.x2 - part.x1) * drawingCm * px,
			y1: (((box.y1 - part.y1) * drawingCm) / ratio) * px,
			y2: (((box.y2 - part.y1) * drawingCm) / ratio) * px
		});
		const standing = pieces.map(({ piece, place }) => {
			const half = reach(piece, place.turn, drawingCm, ratio);
			const box = patch({
				x1: place.x - half.x,
				y1: place.y - half.y,
				x2: place.x + half.x,
				y2: place.y + half.y
			});
			const w = widthOf(piece.name);
			const isOn =
				!isRug(piece.name) &&
				!isCornerSofa(piece) &&
				place.turn % 90 === 0 &&
				box.x2 - box.x1 >= w &&
				box.y2 - box.y1 >= high;
			return { piece, box, w, isOn };
		});
		const words: Record<string, { text: string; kind: 'on' | 'beside' | 'size' }> = {};
		const wanted: Label[] = rooms.map((room, i) => {
			const isMeasured = measuredText(measured[i]) !== '';
			const size = `${isMeasured ? '✓ ' : ''}${sizeText(room, drawingCm, ratio, measured[i])}`;
			words[`room-${i}`] = { text: size, kind: 'size' };
			const w = widthOf(size);
			return {
				key: `room-${i}`,
				w,
				h: high,
				spots: inside(patch(room), w, high, widthOf(room.name))
			};
		});
		for (const { piece, box, w, isOn } of standing) {
			if (isOn) continue;
			words[piece.id] = { text: piece.name, kind: 'beside' };
			// Nothing is printed in the middle of a rug, as a room's name is in a room.
			const middle = { x: (box.x1 + box.x2 - w) / 2, y: (box.y1 + box.y2 - high) / 2 };
			const spots = isRug(piece.name) ? [...inside(box, w, high), middle] : around(box, w, high);
			wanted.push({ key: piece.id, w, h: high, spots });
		}
		const placed = placeLabels(
			wanted,
			standing.filter(({ piece }) => !isRug(piece.name)).map(({ box }) => box),
			{ x1: 0, y1: 0, x2: wide, y2: scaled.heightCm * px }
		);
		return [
			...Object.entries(placed).map(([key, at]) => ({ key, ...at, ...words[key] })),
			...standing
				.filter(({ isOn }) => isOn)
				.map(({ piece, box, w }) => ({
					key: piece.id,
					x: (box.x1 + box.x2 - w) / 2,
					y: (box.y1 + box.y2 - high) / 2,
					text: piece.name,
					kind: 'on' as const
				}))
		];
	});
</script>

<div class="view" class:whole={!scaled}>
	{#if scaled && frame}
		{@const { part, drawingCm, ratio, rooms } = scaled}
		<div
			class="part"
			data-cm={Math.round(scaled.widthCm)}
			style:--frame={frame.widthCm / frame.heightCm}
			style:--share={scaled.widthCm / frame.widthCm}
			style:aspect-ratio={scaled.widthCm / scaled.heightCm}
			bind:clientWidth={wide}
		>
			<div
				class="sheet"
				style:width="{100 / (part.x2 - part.x1)}%"
				style:height="{100 / (part.y2 - part.y1)}%"
				style:left="{(-100 * part.x1) / (part.x2 - part.x1)}%"
				style:top="{(-100 * part.y1) / (part.y2 - part.y1)}%"
			>
				{#if !failed}
					<img
						src={plan.picture}
						alt={m.compare_plans_drawing_of({ name })}
						referrerpolicy="no-referrer"
						{@attach shape}
						onerror={missing}
					/>
					{#if plan.drawn.length > 0}
						<ClearedPlan src={clearedSrc} drawn={plan.drawn} {rooms} />
					{/if}
				{/if}
				<svg viewBox="0 0 {drawingCm} {drawingCm / ratio}" aria-hidden="true">
					{#each rooms as room, i (i)}
						<rect
							class="room"
							x={room.x1 * drawingCm}
							y={(room.y1 * drawingCm) / ratio}
							width={(room.x2 - room.x1) * drawingCm}
							height={((room.y2 - room.y1) * drawingCm) / ratio}
						/>
					{/each}
					{#each pieces as { piece, place } (piece.id)}
						{@const { width_cm: w, depth_cm: d } = piece}
						<g
							class="piece"
							class:rug={isRug(piece.name)}
							data-piece={piece.name}
							transform="translate({place.x * drawingCm} {(place.y * drawingCm) /
								ratio}) rotate({place.turn}) translate({-w / 2} {-d / 2})"
						>
							{#if isCornerSofa(piece)}
								{@const arm = armAt(piece, place, roomAt(place, rooms), drawingCm, ratio)}
								<path d={cornerPath(piece, arm)} />
								<path class="back" d="M0 0H{w}M{arm < 0 ? 0 : w} 0V{d}" />
							{:else}
								<rect width={w} height={d} />
								{#if hasBack(piece.name)}<path class="back" d="M0 0H{w}" />{/if}
							{/if}
						</g>
					{/each}
				</svg>
			</div>
			{#each labels as { key, x, y, text, kind } (key)}
				<span class={kind} style:left="{x}px" style:top="{y}px" aria-hidden="true">{text}</span>
			{/each}
		</div>
	{:else if !failed}
		<img
			src={plan.picture}
			alt={m.compare_plans_drawing_of({ name })}
			referrerpolicy="no-referrer"
			{@attach shape}
			onerror={missing}
		/>
	{/if}
</div>
{#if failed}<p role="status">{m.floor_plan_failed()}</p>{/if}

<style>
	.view {
		/* The same for every drawing on the page, or they would not be at the same scale. */
		--high: max(16rem, 62svh);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
		overflow: hidden;
	}

	/* As wide as its share of the frame that all the drawings fit in. */
	.part {
		position: relative;
		width: calc(min(100%, var(--high) * var(--frame)) * var(--share));
		margin-inline: auto;
		overflow: hidden;
	}

	.sheet {
		position: absolute;
	}

	.sheet img,
	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}

	.whole img {
		display: block;
		max-width: 100%;
		max-height: var(--high);
		margin-inline: auto;
	}

	svg * {
		vector-effect: non-scaling-stroke;
	}

	.room {
		fill: none;
		stroke: var(--color-drawing-room);
		stroke-width: 1px;
		stroke-dasharray: 4 3;
	}

	.piece {
		fill: color-mix(in srgb, var(--color-shell) 40%, transparent);
		stroke: var(--color-shell);
		stroke-width: 1.5px;
	}

	.piece.rug {
		fill: color-mix(in srgb, var(--color-shell) 14%, transparent);
	}

	/* Which side is the back, as on the furniture page. */
	.back {
		fill: none;
		stroke-width: 4px;
	}

	span {
		position: absolute;
		padding-inline: 3px;
		font-size: 0.75rem;
		line-height: 0.9375rem;
		white-space: nowrap;
		pointer-events: none;
	}

	.size {
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-drawing-room-text);
	}

	.beside {
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-shell);
	}

	.on {
		border-radius: 2px;
		background: var(--color-shell);
		color: var(--color-shell-text);
		font-family: var(--font-label);
		font-weight: 700;
	}

	p {
		margin: 0.5rem 0 0;
	}
</style>
