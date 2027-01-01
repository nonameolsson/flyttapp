import { SONIOX_API_KEY } from '$app/env/private';

/**
 * Keys for turning speech into text (voice mode), from Soniox. The browser
 * sends the sound straight to Soniox, so it needs a key of its own: one that
 * works for a single connection, started within a minute. Only the EU service
 * is used, so SONIOX_API_KEY must belong to a project in the EU region.
 */

const KEY_URL = 'https://api.eu.soniox.com/v1/auth/temporary-api-key';
/** A connection is cut after this, whatever the browser does. */
export const MAX_LISTENING_SECONDS = 30 * 60;

export function voiceEnabled(): boolean {
	return Boolean(SONIOX_API_KEY);
}

export type VoiceKey =
	{ ok: true; key: string } | { ok: false; reason: 'no_key' | 'refused' | 'failed' };

export async function temporaryVoiceKey(fetcher: typeof fetch = fetch): Promise<VoiceKey> {
	if (!SONIOX_API_KEY) return { ok: false, reason: 'no_key' };
	try {
		const response = await fetcher(KEY_URL, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${SONIOX_API_KEY}`,
				'content-type': 'application/json'
			},
			body: JSON.stringify({
				usage_type: 'transcribe_websocket',
				expires_in_seconds: 60,
				single_use: true,
				max_session_duration_seconds: MAX_LISTENING_SECONDS
			}),
			signal: AbortSignal.timeout(8_000)
		});
		if (!response.ok) {
			console.error('Soniox gave no temporary key', response.status);
			return { ok: false, reason: [401, 403].includes(response.status) ? 'refused' : 'failed' };
		}
		const { api_key } = (await response.json()) as { api_key?: unknown };
		if (typeof api_key !== 'string' || !api_key) throw new Error('no key in the answer');
		return { ok: true, key: api_key };
	} catch (error) {
		console.error('Soniox gave no temporary key', error instanceof Error ? error.message : error);
		return { ok: false, reason: 'failed' };
	}
}
