// The proposal a member used last on the wishes page (spec 7.1), kept in the
// browser's memory so that "Undo" is still there after a look at the homes.
// It is gone when the app is closed, and never shown to another member.
import type { DescribedWishes } from './describe.ts';

export type UsedProposal = {
	proposal: DescribedWishes;
	/** The values it replaced. */
	previous: DescribedWishes;
};

let kept: { owner: string; used: UsedProposal } | null = null;

/** Keeps what was used, or forgets it (null). Only called from a tap, so never on the server. */
export function keepUsed(owner: string, used: UsedProposal | null): void {
	kept = used && { owner, used };
}

/** What this member used earlier in the visit. */
export function keptUsed(owner: string | undefined): UsedProposal | null {
	return kept && kept.owner === owner ? kept.used : null;
}
