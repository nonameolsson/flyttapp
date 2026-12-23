import type { Factor, FactorScore } from '#lib/scoring.ts';

/** At most this many factors are named each way. */
const NAMED = 2;
/** A factor pulls the score up from here, and down below `LOW`; both as sub-scores. */
const HIGH = 0.75;
const LOW = 0.5;

/**
 * Which factors pull a listing's score up and which pull it down, the ones
 * that matter most first: how far from the neutral 0.5 the factor is, times
 * the member's weight. Factors without data or without a say are left out.
 */
export function scoreReasons(factors: readonly FactorScore[]): { up: Factor[]; down: Factor[] } {
	const pull = ({ value, weight }: FactorScore) => Math.abs(value - 0.5) * weight;
	const known = factors
		.filter((factor) => !factor.missing && !factor.unused)
		.sort((a, b) => pull(b) - pull(a));
	const named = (chosen: FactorScore[]) => chosen.slice(0, NAMED).map(({ factor }) => factor);
	return {
		up: named(known.filter(({ value }) => value >= HIGH)),
		down: named(known.filter(({ value }) => value < LOW))
	};
}
