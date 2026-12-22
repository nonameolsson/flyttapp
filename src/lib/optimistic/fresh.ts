import { refreshAll } from '$app/navigation';
import { page } from '$app/state';

let latest = 0;
const waiting = new Set<() => void>();

/**
 * Reloads the page's data and then calls `done`, once data asked for after
 * this call is on the page. SvelteKit drops a reload when a newer one or a
 * navigation starts and still resolves it, so `refreshAll()` alone does not
 * say that: only the newest reload counts, and it is asked again when it was
 * dropped. When no reload gets through (offline), `done` waits for the next.
 */
export async function fresh(done: () => void): Promise<void> {
	waiting.add(done);
	const mine = ++latest;
	for (let attempt = 0; attempt < 3 && mine === latest; attempt++) {
		const before = page.data;
		await refreshAll();
		if (mine !== latest) return;
		if (page.data !== before) {
			const settled = [...waiting];
			waiting.clear();
			for (const each of settled) each();
			return;
		}
	}
}
