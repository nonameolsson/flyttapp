/**
 * How a page follows the other member's phone (the moving boxes, the move-in
 * inspection): it asks often while something happens, and seldom on a phone
 * that lies open on a table. Each question costs a function call and queries.
 */

const OFTEN_MS = 5_000;
const MINUTE = 60_000;

/** Until the next question, by how long nothing has happened here or there. */
export function followDelay(quietMs: number): number {
	if (quietMs < MINUTE) return OFTEN_MS;
	return quietMs < 5 * MINUTE ? 15_000 : MINUTE;
}

/**
 * Asks until `stop`. `read` answers whether there was news. A touch or a key
 * after a quiet while asks at once, so what a member acts on is fresh.
 */
export function follow(read: () => Promise<boolean>): { stir: () => void; stop: () => void } {
	let active = Date.now();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let asking = false;
	let stopped = false;

	const plan = () => {
		clearTimeout(timer);
		if (!stopped) timer = setTimeout(() => void ask(), followDelay(Date.now() - active));
	};
	const ask = async () => {
		if (asking) return;
		asking = true;
		clearTimeout(timer);
		try {
			if (await read()) active = Date.now();
		} finally {
			asking = false;
			plan();
		}
	};
	const stir = () => {
		const slow = followDelay(Date.now() - active) > OFTEN_MS;
		active = Date.now();
		if (slow) void ask();
	};

	window.addEventListener('pointerdown', stir, { passive: true });
	window.addEventListener('keydown', stir);
	plan();
	return {
		stir,
		stop: () => {
			stopped = true;
			clearTimeout(timer);
			window.removeEventListener('pointerdown', stir);
			window.removeEventListener('keydown', stir);
		}
	};
}
