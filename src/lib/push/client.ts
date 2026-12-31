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

/**
 * Where this browser stands with notifications; `not_configured` when the
 * server has no keys, `unknown` when the browser did not answer.
 */
export type PushStatus =
	'not_configured' | Exclude<PushSupport, 'supported'> | 'denied' | 'off' | 'on' | 'unknown';

/** How long the browser gets to answer before the page says that it did not. */
const ANSWER_MS = 3000;

/** The promise's value, or an error when it takes too long: a browser can leave one unanswered. */
export function answered<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`No answer from the browser in ${ms} ms`)), ms);
	});
	return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export async function pushStatus(
	vapidPublicKey: string | null | undefined
): Promise<{ status: PushStatus; subscription: PushSubscription | null }> {
	const none = (status: PushStatus) => ({ status, subscription: null });
	if (!vapidPublicKey) return none('not_configured');
	const support = pushSupport();
	if (support !== 'supported') return none(support);
	if (Notification.permission === 'denied') return none('denied');
	try {
		const subscription = await answered(currentSubscription(), ANSWER_MS);
		return { status: subscription ? 'on' : 'off', subscription };
	} catch (err) {
		console.error(err);
		return none('unknown');
	}
}

/** The active service worker, which subscribing needs. */
async function registration(): Promise<ServiceWorkerRegistration> {
	return answered(navigator.serviceWorker.ready, 10_000);
}

/**
 * Asks for the registration instead of waiting on `ready`, which never settles
 * while no service worker is active. Without a registration there is no subscription.
 */
export async function currentSubscription(): Promise<PushSubscription | null> {
	const current = await navigator.serviceWorker.getRegistration();
	return (await current?.pushManager.getSubscription()) ?? null;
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
