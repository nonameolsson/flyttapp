import { invalidateAll } from '$app/navigation';
import { resolve } from '$app/paths';

/**
 * Fetches listings at once after the household's search areas changed
 * (spec 7.10), and tells the feed while it runs. One shared state for the
 * app: the layout starts it, the feed shows it.
 */
let running = $state(false);
let failed = $state(false);
/** The change already asked for, so a failed fetch is not retried in a loop. */
let tried: string | null = null;

export const areaRefresh = {
	/** The latest fetch got no answer, or a bad one: the hourly run does it instead. */
	get failed() {
		return failed;
	},
	get running() {
		return running;
	},
	/**
	 * Asks the server to fetch for the areas as they are now, then reloads the
	 * page data. `changedAt` is the household's `areas_changed_at`.
	 */
	async start(changedAt: string) {
		if (running || tried === changedAt) return;
		tried = changedAt;
		running = true;
		failed = false;
		try {
			const response = await fetch(resolve('/api/refresh-areas'), { method: 'POST' });
			if (!response.ok) {
				failed = true;
				console.error('Fetching for the new areas failed', response.status);
			}
		} catch (err) {
			failed = true;
			console.error('Fetching for the new areas failed', err);
		} finally {
			running = false;
		}
		await invalidateAll();
	}
};
