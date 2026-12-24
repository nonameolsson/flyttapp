/**
 * The ticks of the check before signing, as they change at a tap (spec 7.3),
 * before the server has answered. By listing id.
 */
import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';
import type { SigningTick } from './signing.ts';
import type { SigningStep } from '#lib/supabase/database.types.ts';

export const signingChanges = new Optimistic<SigningTick[]>();

/** One step ticked or unticked, replacing its saved row. */
export function setSigningTick(
	step: SigningStep,
	done: boolean,
	by: string
): (ticks: SigningTick[]) => SigningTick[] {
	const at = new Date().toISOString();
	return (ticks) => [
		...ticks.filter((tick) => tick.step !== step),
		{ step, done, updated_by: by, updated_at: at }
	];
}
