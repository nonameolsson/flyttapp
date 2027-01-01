<script lang="ts">
	// A room's own piece of the drawing, with an arrow along each side that can be measured
	// (issue #346): which wall is "bredd" is seen here, not remembered.
	import type { Point, Room } from '#lib/furniture.ts';
	import type { MeasuredSide } from '#lib/plan-measure.ts';

	let {
		picture,
		mirrored,
		ratio,
		room,
		door,
		active
	}: {
		picture: string;
		/** It is shown left to right, as on the furniture page. */
		mirrored: boolean;
		/** The drawing's width over its height. */
		ratio: number;
		room: Room;
		/** The picture is of this door, ringed, with `room` as what is seen around it. */
		door?: Point;
		/** The side that is being typed, or is to be measured next. */
		active: MeasuredSide | null;
	} = $props();

	// In heights of the drawing, so that it keeps its shape.
	const box = $derived.by(() => {
		const [left, right] = [room.x1 * ratio, room.x2 * ratio];
		const long = Math.max(right - left, room.y2 - room.y1);
		const size = door ? long : long * 1.5;
		return {
			left,
			right,
			size,
			x: (left + right - size) / 2,
			y: (room.y1 + room.y2 - size) / 2,
			/** How far outside the room its arrows run. */
			out: long * 0.13,
			tip: long * 0.07
		};
	});
	const arrow = (x1: number, y1: number, x2: number, y2: number) => {
		const { tip } = box;
		return y1 === y2
			? `M${x1 + tip} ${y1 - tip}L${x1} ${y1}L${x1 + tip} ${y1 + tip}M${x1} ${y1}H${x2}M${x2 - tip} ${y1 - tip}L${x2} ${y1}L${x2 - tip} ${y1 + tip}`
			: `M${x1 - tip} ${y1 + tip}L${x1} ${y1}L${x1 + tip} ${y1 + tip}M${x1} ${y1}V${y2}M${x1 - tip} ${y2 - tip}L${x1} ${y2}L${x1 + tip} ${y2 - tip}`;
	};
</script>

<svg class:mirrored viewBox="{box.x} {box.y} {box.size} {box.size}" aria-hidden="true">
	<image href={picture} width={ratio} height="1" preserveAspectRatio="none" />
	{#if door}
		<circle cx={door.x * ratio} cy={door.y} r={box.size * 0.13} />
	{:else}
		<rect x={box.left} y={room.y1} width={box.right - box.left} height={room.y2 - room.y1} />
		<path
			class:active={active === 'width_cm'}
			d={arrow(box.left, room.y2 + box.out, box.right, room.y2 + box.out)}
		/>
		<path
			class:active={active === 'length_cm'}
			d={arrow(box.left - box.out, room.y1, box.left - box.out, room.y2)}
		/>
	{/if}
</svg>

<style>
	/* The drawing's own paper and ink, in dark schemes too. */
	svg {
		display: block;
		flex: none;
		width: min(5.5rem, 100%);
		height: auto;
		aspect-ratio: 1;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
	}

	.mirrored {
		transform: scaleX(-1);
	}

	rect {
		fill: color-mix(in srgb, var(--color-drawing-room) 12%, transparent);
	}

	circle,
	path {
		fill: none;
		stroke: var(--color-drawing-room-text);
		stroke-width: 1.5px;
		vector-effect: non-scaling-stroke;
	}

	circle {
		stroke-width: 3px;
	}

	.active {
		stroke-width: 3.5px;
	}
</style>
