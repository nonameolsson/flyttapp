import { afterEach, describe, expect, it, vi } from 'vitest';
import { Microphone } from './microphone.ts';

/** A phone that takes its time to open the microphone. */
function slowPhone() {
	const track = {
		readyState: 'live',
		enabled: true,
		stop() {
			this.readyState = 'ended';
		}
	};
	let allow = () => {};
	const getUserMedia = vi.fn(
		() =>
			new Promise((resolve) => {
				allow = () => resolve({ getTracks: () => [track] });
			})
	);
	vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
	return { track, getUserMedia, allow: () => allow() };
}

describe('Microphone', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('turns off a microphone that opens after the page was left', async () => {
		const phone = slowPhone();
		const microphone = new Microphone();
		const open = microphone.open('webm');
		microphone.close();
		phone.allow();
		await open;
		expect(phone.track.readyState).toBe('ended');
	});

	it('hears nothing when it opens after the member stopped', async () => {
		const phone = slowPhone();
		const microphone = new Microphone();
		const open = microphone.open('webm');
		microphone.stop();
		phone.allow();
		await open;
		expect(phone.track).toMatchObject({ readyState: 'live', enabled: false });
	});

	it('asks once when started again before the first answer', async () => {
		const phone = slowPhone();
		const microphone = new Microphone();
		const first = microphone.open('webm');
		microphone.stop();
		const second = microphone.open('webm');
		phone.allow();
		await Promise.all([first, second]);
		expect(phone.getUserMedia).toHaveBeenCalledTimes(1);
	});
});
