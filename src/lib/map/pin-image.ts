// Pins are drawn as small key tags on a canvas, so they carry the score in the
// stub's own typeface, which the map's glyph fonts do not have. The map asks for
// an image by name when a layer needs one (`styleimagemissing`), and the name
// says what to draw:
//
//   pin:<band>:<score>:<isNew>:<mark>[:selected|:hover]
//   cluster:<count>:<best score>
//   area-key
//   place:<work|school|family|other>
//   places:<count>
//   place-plate
import { OWN_CATEGORIES, type OwnCategory } from '#lib/places.ts';
import type { PinBand, PinMark } from './pins.ts';
import type { MapTokens } from './style.ts';

export type PinRing = 'selected' | 'hover' | null;

export type PinImageSpec =
	| { kind: 'pin'; band: PinBand; score: number; isNew: boolean; mark: PinMark; ring: PinRing }
	| { kind: 'cluster'; count: number; best: number }
	| { kind: 'area-key' }
	| { kind: 'place'; category: OwnCategory }
	| { kind: 'places'; count: number }
	| { kind: 'place-plate' };

const BANDS: readonly PinBand[] = ['strong', 'normal', 'set_aside'];
const MARKS: readonly PinMark[] = ['none', 'acted', 'signed'];

export function pinImageName(spec: PinImageSpec): string {
	switch (spec.kind) {
		case 'pin':
			return `pin:${spec.band}:${spec.score}:${spec.isNew ? 1 : 0}:${spec.mark}${spec.ring ? `:${spec.ring}` : ''}`;
		case 'cluster':
			return `cluster:${spec.count}:${spec.best}`;
		case 'area-key':
			return 'area-key';
		case 'place-plate':
			return 'place-plate';
		case 'place':
			return `place:${spec.category}`;
		case 'places':
			return `places:${spec.count}`;
	}
}

/** The inverse of `pinImageName`; null for a name this module did not make. */
export function parsePinImageName(name: string): PinImageSpec | null {
	if (name === 'area-key') return { kind: 'area-key' };
	if (name === 'place-plate') return { kind: 'place-plate' };
	const [kind, ...parts] = name.split(':');
	if (kind === 'place') {
		const category = parts.join(':') as OwnCategory;
		return OWN_CATEGORIES.includes(category) ? { kind, category } : null;
	}
	if (kind === 'places') {
		const count = Number(parts.join(':'));
		return count > 1 ? { kind, count } : null;
	}
	if (kind === 'cluster') {
		const [count, best] = parts.map(Number);
		return Number.isFinite(count) && Number.isFinite(best) ? { kind, count, best } : null;
	}
	if (kind === 'pin') {
		const [band, score, isNew, mark, ring = ''] = parts;
		if (!BANDS.includes(band as PinBand) || !MARKS.includes(mark as PinMark)) return null;
		if (!Number.isFinite(Number(score)) || !['selected', 'hover', ''].includes(ring)) return null;
		return {
			kind,
			band: band as PinBand,
			score: Number(score),
			isNew: isNew === '1',
			mark: mark as PinMark,
			ring: (ring || null) as PinRing
		};
	}
	return null;
}

export type DrawnImage = {
	image: ImageData;
	pixelRatio: number;
	/** The parts that stretch, in image pixels, for an image fitted around a text. */
	stretchX?: [number, number][];
	stretchY?: [number, number][];
};

const FONT = '"Courier Prime", "Courier New", monospace';
/** Room around a tag for the focus ring. */
const MARGIN = 5;

/** A key tag: chamfered left corners, a tail pointing at the spot when `tail` is set. */
function tagPath(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	tail: number
) {
	const cut = 6;
	const r = 3;
	const cx = x + w / 2;
	ctx.beginPath();
	ctx.moveTo(x + cut, y);
	ctx.lineTo(x + w - r, y);
	ctx.arcTo(x + w, y, x + w, y + r, r);
	ctx.lineTo(x + w, y + h - r);
	ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
	if (tail > 0) {
		ctx.lineTo(cx + 4, y + h);
		ctx.lineTo(cx, y + h + tail);
		ctx.lineTo(cx - 4, y + h);
	}
	ctx.lineTo(x + cut, y + h);
	ctx.lineTo(x, y + h - cut);
	ctx.lineTo(x, y + cut);
	ctx.closePath();
}

function canvasFor(width: number, height: number, ratio: number) {
	const canvas = document.createElement('canvas');
	canvas.width = Math.ceil(width * ratio);
	canvas.height = Math.ceil(height * ratio);
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	ctx.scale(ratio, ratio);
	return { canvas, ctx };
}

function finish(
	ctx: CanvasRenderingContext2D,
	canvas: HTMLCanvasElement,
	ratio: number
): DrawnImage {
	return { image: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: ratio };
}

/** The punched hole with its keyline ring. */
function hole(ctx: CanvasRenderingContext2D, x: number, y: number, tokens: MapTokens) {
	ctx.save();
	ctx.globalCompositeOperation = 'destination-out';
	ctx.beginPath();
	ctx.arc(x, y, 2.6, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();
	ctx.beginPath();
	ctx.arc(x, y, 3.4, 0, Math.PI * 2);
	ctx.strokeStyle = tokens.keyline;
	ctx.lineWidth = 1;
	ctx.stroke();
}

function drawTag(
	spec: Extract<PinImageSpec, { kind: 'pin' | 'cluster' }>,
	tokens: MapTokens,
	ratio: number
): DrawnImage {
	const isPin = spec.kind === 'pin';
	const w = isPin ? 46 : 56;
	const h = isPin ? 26 : 38;
	const tail = isPin ? 6 : 0;
	const { canvas, ctx } = canvasFor(w + MARGIN * 2, h + tail + MARGIN * 2, ratio);
	const x = MARGIN;
	const y = MARGIN;

	const signed = isPin && spec.mark === 'signed';
	const fill = isPin
		? signed
			? tokens.shell
			: spec.band === 'strong'
				? tokens.light
				: spec.band === 'set_aside'
					? tokens.bg
					: tokens.surface
		: tokens.surface;

	ctx.lineJoin = 'round';
	if (isPin && spec.ring) {
		// The focus ring the key tag uses: 3px of accent outside the keyline.
		tagPath(ctx, x, y, w, h, tail);
		ctx.strokeStyle = tokens.accent;
		ctx.lineWidth = spec.ring === 'selected' ? 7 : 4;
		ctx.stroke();
	}
	tagPath(ctx, x, y, w, h, tail);
	ctx.fillStyle = fill;
	ctx.fill();
	ctx.strokeStyle = signed ? tokens.shell : tokens.keyline;
	ctx.lineWidth = 1.5;
	if (isPin && spec.band === 'set_aside') ctx.setLineDash([3, 2.5]);
	ctx.stroke();
	ctx.setLineDash([]);

	hole(ctx, x + 10, y + h / 2, tokens);

	const textX = x + 10 + (w - 10) / 2 + 2;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	const lit = isPin && spec.band === 'strong';
	ctx.fillStyle = signed ? tokens.shellText : lit ? tokens.lightInk : tokens.carbon;
	if (isPin) {
		ctx.font = `700 14px ${FONT}`;
		ctx.fillText(String(spec.score), textX, y + h / 2 + 0.5);
	} else {
		// The number of homes in the cluster, and the best score among them.
		ctx.font = `700 17px ${FONT}`;
		ctx.fillText(String(spec.count), textX, y + 14);
		ctx.font = `700 10.5px ${FONT}`;
		ctx.fillStyle = tokens.muted;
		ctx.fillText(`\u2191${spec.best}`, textX, y + h - 8);
	}

	if (isPin && spec.isNew) {
		// The "Ny" dot, at the corner of the tag.
		ctx.beginPath();
		ctx.arc(x + w - 1, y + 1, 4.5, 0, Math.PI * 2);
		ctx.fillStyle = tokens.accent;
		ctx.fill();
		ctx.strokeStyle = tokens.surface;
		ctx.lineWidth = 1.8;
		ctx.stroke();
	}
	if (isPin && spec.mark === 'acted') {
		// A bookmark flag, like the one on Spara, for a listing the household has acted on.
		ctx.beginPath();
		ctx.moveTo(x + w - 14, y + h - 1);
		ctx.lineTo(x + w - 7, y + h - 1);
		ctx.lineTo(x + w - 7, y + h + 8);
		ctx.lineTo(x + w - 10.5, y + h + 5);
		ctx.lineTo(x + w - 14, y + h + 8);
		ctx.closePath();
		ctx.fillStyle = tokens.accent;
		ctx.fill();
		ctx.strokeStyle = tokens.surface;
		ctx.lineWidth = 1;
		ctx.stroke();
	}
	return finish(ctx, canvas, ratio);
}

/** The house-key mark of the logo, for a search area's center. */
function drawAreaKey(tokens: MapTokens, ratio: number): DrawnImage {
	const size = 30;
	const { canvas, ctx } = canvasFor(size, size, ratio);
	ctx.scale(size / 64, size / 64);
	ctx.lineJoin = 'round';
	const bow = new Path2D('M6 31 18 20l12 11v15H6z');
	const shaft = new Path2D('M30 35.2h28v3.6H30zM48 38h3.6v7H48zM54.4 38H58v5h-3.6z');
	// A halo in the ground colour keeps the mark readable over roads.
	ctx.strokeStyle = tokens.bg;
	ctx.lineWidth = 9;
	ctx.stroke(bow);
	ctx.stroke(shaft);
	ctx.fillStyle = tokens.bg;
	ctx.fill(shaft);
	ctx.strokeStyle = tokens.text;
	ctx.lineWidth = 3.6;
	ctx.stroke(bow);
	ctx.fillStyle = tokens.text;
	ctx.fill(shaft);
	ctx.fillStyle = tokens.light;
	ctx.strokeStyle = tokens.text;
	ctx.lineWidth = 2.4;
	ctx.fillRect(13.5, 32.5, 9, 7.5);
	ctx.strokeRect(13.5, 32.5, 9, 7.5);
	return finish(ctx, canvas, ratio);
}

/** The symbol of each kind of own place, on a 24-unit grid. */
export const PLACE_SYMBOLS: Record<OwnCategory, string> = {
	// A briefcase, a mortarboard, a heart and a star.
	work: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
	school: 'M2 9.5 12 5l10 4.5L12 14zM6.5 12v5c3 2.4 8 2.4 11 0v-5M22 9.5V16',
	family: 'M12 19.5 4.6 12a4.6 4.6 0 0 1 7.4-5.2A4.6 4.6 0 0 1 19.4 12z',
	other: 'm12 4 2.4 5.2 5.6.7-4.1 3.9 1 5.6-4.9-2.7-4.9 2.7 1-5.6L4 9.9l5.6-.7z'
};

/**
 * One of the household's own places: a round accent disc, so it is told from
 * the homes' key tags by its shape as well as its colour. Places too close to
 * tell apart share one with their number.
 */
function drawPlace(what: OwnCategory | number, tokens: MapTokens, ratio: number): DrawnImage {
	const size = 32;
	const { canvas, ctx } = canvasFor(size, size, ratio);
	const middle = size / 2;
	// A ring in the ground colour keeps the disc apart from a tag beside it.
	ctx.beginPath();
	ctx.arc(middle, middle, 15, 0, Math.PI * 2);
	ctx.fillStyle = tokens.bg;
	ctx.fill();
	ctx.beginPath();
	ctx.arc(middle, middle, 13, 0, Math.PI * 2);
	ctx.fillStyle = tokens.accent;
	ctx.fill();
	if (typeof what === 'number') {
		ctx.font = `700 15px ${FONT}`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = tokens.surface;
		ctx.fillText(String(what), middle, middle + 1);
		return finish(ctx, canvas, ratio);
	}
	const symbol = 16;
	ctx.translate(middle - symbol / 2, middle - symbol / 2);
	ctx.scale(symbol / 24, symbol / 24);
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	ctx.lineWidth = 2.4;
	ctx.strokeStyle = tokens.surface;
	ctx.stroke(new Path2D(PLACE_SYMBOLS[what]));
	return finish(ctx, canvas, ratio);
}

/** The paper label behind a tapped place's whole name; the map stretches it to fit. */
function drawPlate(tokens: MapTokens, ratio: number): DrawnImage {
	const size = 16;
	const { canvas, ctx } = canvasFor(size, size, ratio);
	ctx.beginPath();
	ctx.roundRect(0.5, 0.5, size - 1, size - 1, 3);
	ctx.fillStyle = tokens.surface;
	ctx.fill();
	ctx.strokeStyle = tokens.keyline;
	ctx.lineWidth = 1;
	ctx.stroke();
	const middle: [number, number][] = [[5 * ratio, 11 * ratio]];
	return { ...finish(ctx, canvas, ratio), stretchX: middle, stretchY: middle };
}

export function drawPinImage(spec: PinImageSpec, tokens: MapTokens, ratio: number): DrawnImage {
	if (spec.kind === 'area-key') return drawAreaKey(tokens, ratio);
	if (spec.kind === 'place-plate') return drawPlate(tokens, ratio);
	if (spec.kind === 'place') return drawPlace(spec.category, tokens, ratio);
	if (spec.kind === 'places') return drawPlace(spec.count, tokens, ratio);
	return drawTag(spec, tokens, ratio);
}
