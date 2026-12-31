/**
 * The check before the household pays or signs (spec 7.3, issue #299): which
 * steps a home has, which are done and when the check is shown. It only says
 * what has been looked at, never that a home is safe. Pure, so it can be tested.
 */
import { formText } from '#lib/form.ts';
import type { Letting } from '#lib/letting.ts';
import type { ContractType, ListingStatusName, SigningStep } from '#lib/supabase/database.types.ts';

/** `signs` is answered by the ad's warning signs; the others are ticked by a member. */
export type CheckStep = 'signs' | SigningStep;

export const TICKED_STEPS = ['seen', 'landlord', 'sublet', 'contract'] as const;

/** A saved tick, as the page reads it. */
export type SigningTick = {
	step: SigningStep;
	done: boolean;
	updated_by: string | null;
	updated_at: string;
};

/**
 * Whether the app has read the ad for warning signs: the home comes from a
 * source it checks (`checked`, as `checkedForSigns()` says) and there is a text
 * to read. When it has not, finding none means nothing.
 */
export function signsLooked(checked: boolean, description: string | null): boolean {
	return checked && Boolean(description?.trim());
}

/**
 * The steps that count. The signs step does not where nobody has looked for
 * signs, unless there is one anyway: the household's own flag.
 */
export function countedSteps(steps: CheckStep[], looked: boolean, openSigns: number): CheckStep[] {
	return steps.filter((step) => step !== 'signs' || looked || openSigns > 0);
}

/** A first-hand home is not sublet; one whose contract is not known may well be. */
export function signingSteps(contract: ContractType): CheckStep[] {
	return [
		'signs',
		...TICKED_STEPS.filter((step) => step !== 'sublet' || contract !== 'first_hand')
	];
}

/**
 * From a saved home until it is over; also once signed, when the deposit is often
 * still to be paid. A queue landlord's home is left
 * out: the landlord is known, and the queue decides who gets it.
 */
export function signingShown(status: ListingStatusName, letting: Letting): boolean {
	return (
		letting !== 'queue' &&
		['saved', 'applied', 'viewing_booked', 'offered', 'signed'].includes(status)
	);
}

/** The counted steps that are done: the signs step only when no sign is left open. */
export function signingDone(
	steps: CheckStep[],
	ticks: SigningTick[],
	openSigns: number
): Set<CheckStep> {
	const ticked = new Set<CheckStep>(ticks.filter((tick) => tick.done).map((tick) => tick.step));
	return new Set(steps.filter((step) => (step === 'signs' ? openSigns === 0 : ticked.has(step))));
}

/** Whether the viewing checklist or its photos say that someone has been there. */
export function viewingUsed(
	rows: { done: boolean; mark: string | null; answer: string | null }[],
	photos: number
): boolean {
	return photos > 0 || rows.some((row) => row.done || row.mark !== null || Boolean(row.answer));
}

/** The tick a form sends: the step, and whether its box is ticked. */
export function parseSigningForm(form: FormData): { step: SigningStep; done: boolean } | null {
	const step = formText(form, 'step');
	if (!(TICKED_STEPS as readonly string[]).includes(step)) return null;
	return { step: step as SigningStep, done: form.has('done') };
}
