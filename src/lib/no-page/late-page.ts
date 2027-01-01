// What the service worker does when a page neither comes nor fails (spec 9,
// Splash screen): the splash or the page before would stay without a word. After
// a while it shows /slow instead, and keeps waiting for the page meanwhile.

/** How long a page may take before /slow is shown in its place. */
export const SLOW_AFTER_MS = 10_000;

/**
 * How long the first page may take, when the app is opened from an iPhone's home
 * screen, before the start page (start-page.ts) is shown while it is on its way.
 */
export const START_AFTER_MS = 100;

/** How long a page that came late is kept for the window that wanted it. */
export const LATE_KEPT_MS = 60_000;

/**
 * Whether /slow may stand in for this address. Not for a file (the PDF, the data
 * download), which may take its time, and not for an email link: it works once,
 * and trying again would spend it.
 */
export const mayBeSlow = (pathname: string): boolean =>
	!pathname.startsWith('/auth/') && !/\.[a-z]+$/.test(pathname);

const withoutHash = (url: string) => url.split('#')[0];

type Late<Answer> = {
	url: string;
	answer: Promise<Answer>;
	came: boolean;
	since: number;
	/** When it was asked for, if the start page is what stands in for it. */
	startedAt: number | null;
};

/** The page that is late: one at a time, the last one asked for. */
export class LatePage<Answer> {
	#late: Late<Answer> | null = null;

	/**
	 * The page's answer, or null when it has not come in time. It is then kept,
	 * and the next call for the same address gets whichever answers first: that
	 * one or the new one. Throws when there is no connection.
	 *
	 * `starting`: the start page is shown in its place, almost at once. The call
	 * after that is the start page's, and waits for what is left of the time.
	 */
	async within(address: string, ask: (again: boolean) => Promise<Answer>, starting = false) {
		const url = withoutHash(address);
		// A page of someone's own is never kept longer than it has to be.
		const kept = this.#late?.url === url && this.#fresh(this.#late) ? this.#late : null;
		this.#late = null;
		if (kept?.came) return kept.answer;

		const startedAt = kept?.startedAt ?? null;
		let answer: Promise<Answer>;
		if (kept && startedAt !== null) answer = kept.answer;
		else {
			// Asked again, because a request can hang on a connection that is gone.
			const asked = ask(kept !== null);
			answer = kept ? Promise.race([kept.answer.catch(() => asked), asked]) : asked;
		}
		const ms = starting
			? START_AFTER_MS
			: startedAt === null
				? SLOW_AFTER_MS
				: Math.max(0, startedAt + SLOW_AFTER_MS - Date.now());
		const askedAt = Date.now();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const tooLong = new Promise<null>((resolve) => {
			timer = setTimeout(() => resolve(null), ms);
		});
		try {
			const first = await Promise.race([answer, tooLong]);
			if (first === null) this.#keep(url, answer, starting ? askedAt : null);
			return first;
		} finally {
			clearTimeout(timer);
		}
	}

	/** Settles when the late page has come or failed; at once when none is late. */
	async settled(address: string): Promise<void> {
		if (this.#late?.url !== withoutHash(address)) return;
		await this.#late.answer.then(
			() => undefined,
			() => undefined
		);
	}

	#fresh = (late: Late<Answer>) => !late.came || Date.now() - late.since < LATE_KEPT_MS;

	#keep(url: string, answer: Promise<Answer>, startedAt: number | null) {
		const late: Late<Answer> = { url, answer, came: false, since: Date.now(), startedAt };
		this.#late = late;
		answer.then(
			() => {
				late.came = true;
				late.since = Date.now();
			},
			() => {
				// Failed for good: the next try asks anew.
				if (this.#late === late) this.#late = null;
			}
		);
	}
}
