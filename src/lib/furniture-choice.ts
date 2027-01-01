import type { Furniture } from '#lib/furniture.ts';

/**
 * What becomes of each piece of furniture in a move (issue #358, spec 7.21, 7.19).
 * The choice belongs to the piece. What goes, and what is still to buy, is on the
 * shared lists too, and the database keeps the two the same.
 */

/** What a member can choose for something the household owns. */
export const CHOICES = ['bring', 'sell', 'give', 'throw'] as const;
/** 'buy' is a piece that is not owned yet. */
export type FurnitureChoice = (typeof CHOICES)[number] | 'buy';

/** A posted choice: empty takes it back, and undefined is none of them. */
export function parseChoice(raw: string): FurnitureChoice | null | undefined {
	return raw === '' ? null : ([...CHOICES, 'buy'] as const).find((choice) => choice === raw);
}

/** Leaves the household: it is on the list Get rid of. */
export const goes = (choice: string | null | undefined) =>
	choice === 'sell' || choice === 'give' || choice === 'throw';

/**
 * Sold, given away or thrown out already: ticked on the list, or tidied away from
 * it afterwards. Without a plan there is no list, and nothing is known to be gone.
 */
export const isGone = (
	choice: string | null | undefined,
	row: { list: string; done_at: string | null } | null | undefined,
	hasPlan: boolean
) => hasPlan && goes(choice) && !(row?.list === 'part' && !row.done_at);

/** "Stol 2" is a "Stol": several alike are numbered when they are added. */
const baseName = (name: string) => name.replace(/ \d+$/, '').toLowerCase();

/** The pieces nobody has decided about that are like this one, which often goes the same way. */
export const alikeUndecided = <
	T extends Pick<Furniture, 'id' | 'name' | 'width_cm' | 'depth_cm' | 'choice'>
>(
	pieces: readonly T[],
	piece: T
): T[] =>
	pieces.filter(
		(other) =>
			!other.choice &&
			other.id !== piece.id &&
			other.width_cm === piece.width_cm &&
			other.depth_cm === piece.depth_cm &&
			baseName(other.name) === baseName(piece.name)
	);

type Piece = Pick<Furniture, 'id' | 'coming' | 'choice'>;

/** Stands on the drawings: what comes along, and what the household plans to buy. */
export const inNewHome = ({ coming, choice }: Omit<Piece, 'id'>) =>
	coming !== false || choice === 'buy';

/** How many pieces nobody has decided about yet. */
export const leftToDecide = (pieces: readonly Pick<Piece, 'choice'>[]) =>
	pieces.filter(({ choice }) => !choice).length;

/**
 * The pieces to go through, those that stand on no drawing first. The order does
 * not follow the choices, so that nothing moves under the finger.
 */
export function toGoThrough<T extends Piece>(
	pieces: readonly T[],
	placed: ReadonlySet<string>
): T[] {
	const last = (piece: T) => Number(placed.has(piece.id));
	return pieces.toSorted((a, b) => last(a) - last(b));
}
