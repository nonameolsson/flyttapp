/**
 * Browser side of web push (spec 7.4): what this browser supports, and
 * subscribing or unsubscribing it. Used by the settings page.
 */
import { isAppleMobile } from '#lib/device.ts';
import { isStandalone } from '#lib/install/state.svelte.ts';

export type PushSupport = 'supported' | 'unsupported' | 'install';

/**
 * Whether this browser can receive push. On iPhone and iPad, push only works
 * once the app is added to the home screen (iOS 16.4+), so "install" means
 * the member should do that first.
 */
export function pushSupport(): PushSupport {
	if (isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) && !isStandalone()) {
		return 'install';
	}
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

/** Where this browser stands with notifications; `not_configured` when the server has no keys. */
export type PushStatus =
	'not_configured' | Exclude<PushSupport, 'supported'> | 'denied' | 'off' | 'on';

export async function pushStatus(
	vapidPublicKey: string | null | undefined
): Promise<{ status: PushStatus; subscription: PushSubscription | null }> {
	const none = (status: PushStatus) => ({ status, subscription: null });
	if (!vapidPublicKey) return none('not_configured');
	const support = pushSupport();
	if (support !== 'supported') return none(support);
	if (Notification.permission === 'denied') return none('denied');
	const subscription = await currentSubscription();
	return { status: subscription ? 'on' : 'off', subscription };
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
