/**
 * Browser side of web push (spec 7.4): what this browser supports, and
 * subscribing or unsubscribing it. Used by the settings page.
 */

export type PushSupport = 'supported' | 'unsupported' | 'install';

/** iPhone and iPad (iPadOS reports itself as a Mac with touch). */
export function isAppleMobile(userAgent: string, maxTouchPoints: number): boolean {
	return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Whether this browser can receive push. On iPhone and iPad, push only works
 * once the app is added to the home screen (iOS 16.4+), so "install" means
 * the member should do that first.
 */
export function pushSupport(): PushSupport {
	const standalone =
		window.matchMedia('(display-mode: standalone)').matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true;
	if (isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) && !standalone) return 'install';
	const supported =
		'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
	return supported ? 'supported' : 'unsupported';
}

/** A base64url VAPID key as the bytes `pushManager.subscribe` expects. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
	const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
	const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

async function registration(): Promise<ServiceWorkerRegistration> {
	return navigator.serviceWorker.ready;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
	return (await registration()).pushManager.getSubscription();
}

/** Tells the server about this browser's subscription (and the member's time zone). */
export async function saveSubscription(subscription: PushSubscription): Promise<void> {
	const response = await fetch('/api/push-subscription', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			...subscription.toJSON(),
			timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
		})
	});
	if (!response.ok) throw new Error(`Saving the subscription failed (${response.status})`);
}

/**
 * Asks for permission and subscribes this browser. Returns "denied" when the
 * member (or the browser) said no.
 */
export async function subscribe(vapidPublicKey: string): Promise<'on' | 'denied'> {
	const permission = await Notification.requestPermission();
	if (permission !== 'granted') return 'denied';

	const pushManager = (await registration()).pushManager;
	const subscription =
		(await pushManager.getSubscription()) ??
		(await pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: keyBytes(vapidPublicKey)
		}));
	await saveSubscription(subscription);
	return 'on';
}

export async function unsubscribe(): Promise<void> {
	const subscription = await currentSubscription();
	if (!subscription) return;
	await fetch('/api/push-subscription', {
		method: 'DELETE',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ endpoint: subscription.endpoint })
	});
	await subscription.unsubscribe();
}
