/**
 * Keeps the screen on while a page is worked from with full hands (spec 7.19).
 * Call it as the page opens; what it returns lets the screen go dark again. A
 * browser without the lock, or one that refuses it, such as on low battery,
 * changes nothing.
 */
export function keepScreenOn(): () => void {
	let lock: WakeLockSentinel | null = null;
	let asking = false;
	let stopped = false;
	const ask = async (): Promise<void> => {
		// The browser lets go by itself when the app is in the background.
		if (stopped || asking || document.visibilityState !== 'visible') return;
		if (lock && !lock.released) return;
		asking = true;
		try {
			lock = (await navigator.wakeLock?.request('screen')) ?? null;
			if (stopped) void lock?.release().catch(() => {});
		} catch {
			// Refused: the phone's own time limit counts.
		}
		asking = false;
	};
	const seen = () => void ask();
	document.addEventListener('visibilitychange', seen);
	seen();
	return () => {
		stopped = true;
		document.removeEventListener('visibilitychange', seen);
		void lock?.release().catch(() => {});
	};
}
