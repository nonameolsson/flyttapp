// The checklist's photos on their way to the server (spec 7.15). They go on
// being sent after the member has left for the rating, and that page says how
// many are left and shows them once they are there.

type PhotoQueue = {
	readonly listingId: string;
	readonly count: number;
	readonly failed: boolean;
	readonly full: boolean;
	/** Those that reached the server, by id. */
	readonly arrived: readonly string[];
};

class Unsent {
	/** The last checklist opened in this visit; only ever set in the browser. */
	queue = $state.raw<PhotoQueue | null>(null);
}

export const unsent = new Unsent();
