/** How long an answer serves the other municipalities of the same run. */
const SHARED_MS = 5 * 60_000;

/**
 * Keeps what a source answered for a few minutes, for a source that lists every
 * home in one request but runs once per municipality. A failed read is not kept.
 */
export function sharedAnswer<T>(
	read: (fetcher: typeof fetch) => Promise<T>,
	now: () => number = Date.now
): (fetcher: typeof fetch) => Promise<T> {
	let last: { at: number; fetcher: typeof fetch; answer: T } | null = null;
	return async (fetcher) => {
		if (last && last.fetcher === fetcher && now() - last.at < SHARED_MS) return last.answer;
		const answer = await read(fetcher);
		last = { at: now(), fetcher, answer };
		return answer;
	};
}
