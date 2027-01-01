import { afterEach, describe, expect, it, vi } from 'vitest';
import { temporaryVoiceKey } from './soniox.ts';

const env = vi.hoisted((): { SONIOX_API_KEY?: string } => ({ SONIOX_API_KEY: 'lasting' }));
vi.mock('$app/env/private', () => ({
	get SONIOX_API_KEY() {
		return env.SONIOX_API_KEY;
	}
}));
vi.spyOn(console, 'error').mockImplementation(() => {});

afterEach(() => {
	env.SONIOX_API_KEY = 'lasting';
});

const answers = (status: number, body: unknown) =>
	vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

describe('temporaryVoiceKey', () => {
	it('asks the EU service for a key that works once', async () => {
		const fetcher = answers(201, { api_key: 'short' });
		expect(await temporaryVoiceKey(fetcher)).toEqual({ ok: true, key: 'short' });
		const [url, init] = fetcher.mock.calls[0];
		expect(url).toMatch(/^https:\/\/api\.eu\.soniox\.com\//);
		expect(JSON.parse(init?.body as string)).toMatchObject({
			usage_type: 'transcribe_websocket',
			single_use: true
		});
	});

	it('says why there is no key', async () => {
		expect(await temporaryVoiceKey(answers(401, {}))).toEqual({ ok: false, reason: 'refused' });
		expect(await temporaryVoiceKey(answers(500, {}))).toEqual({ ok: false, reason: 'failed' });
		expect(await temporaryVoiceKey(answers(201, {}))).toEqual({ ok: false, reason: 'failed' });
		env.SONIOX_API_KEY = undefined;
		const fetcher = answers(201, { api_key: 'short' });
		expect(await temporaryVoiceKey(fetcher)).toEqual({ ok: false, reason: 'no_key' });
		expect(fetcher).not.toHaveBeenCalled();
	});
});
