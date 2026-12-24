import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { headingOf } from './look.ts';
import { Sight } from './sight.svelte.ts';

/** Stand-ins for the phone: a camera answered by hand, and events sent by hand. */
let page: EventTarget;
let openCamera: (stream: MediaStream) => void;
let refuseCamera: (error: Error) => void;
let requestPermission: ReturnType<typeof vi.fn>;
const clearWatch = vi.fn();

function camera() {
	const track = { stop: vi.fn(), enabled: true, readyState: 'live' };
	return { track, stream: { getTracks: () => [track] } as unknown as MediaStream };
}

function turned(values: Record<string, number | boolean>) {
	page.dispatchEvent(Object.assign(new Event('deviceorientation'), { absolute: false }, values));
}

/** Lets the answers that are already given arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
	page = new EventTarget();
	requestPermission = vi.fn(() => Promise.resolve('granted'));
	vi.stubGlobal('window', page);
	vi.stubGlobal('document', new EventTarget());
	vi.stubGlobal('screen', { orientation: { angle: 0 } });
	vi.stubGlobal('DeviceOrientationEvent', { requestPermission });
	vi.stubGlobal('navigator', {
		geolocation: { watchPosition: () => 7, clearWatch },
		mediaDevices: {
			getUserMedia: () =>
				new Promise((resolve, reject) => ([openCamera, refuseCamera] = [resolve, reject]))
		}
	});
});

afterEach(() => vi.unstubAllGlobals());

describe('Sight', () => {
	it('asks about motion before anything else, while the tap still counts', () => {
		const sight = new Sight();
		void sight.start();
		expect(requestPermission).toHaveBeenCalled();
		sight.stop();
	});

	it('turns off a camera that opens after the view was closed', async () => {
		const sight = new Sight();
		void sight.start();
		await settle();
		sight.stop();
		const { track, stream } = camera();
		openCamera(stream);
		await settle();
		expect(track.stop).toHaveBeenCalled();
		expect(sight.stream).toBeNull();
	});

	it('goes on without a picture, and stops everything when closed', async () => {
		const sight = new Sight();
		void sight.start();
		await settle();
		refuseCamera(new Error('refused'));
		await settle();
		expect([sight.noPicture, sight.problem]).toEqual([true, null]);
		sight.stop();
		expect(clearWatch).toHaveBeenCalledWith(7);
	});

	it('says so when the motion sensors are refused', async () => {
		requestPermission.mockResolvedValue('denied');
		const sight = new Sight();
		await sight.start();
		expect(sight.problem).toBe('motion');
	});

	it("keeps an iPhone's north when its compass turns round past the horizon", async () => {
		const sight = new Sight();
		void sight.start();
		await settle();
		// Pointing east, by a count of its own; raised past upright the compass says west.
		turned({ alpha: 33, beta: 50, gamma: 0, webkitCompassHeading: 90, webkitCompassAccuracy: 10 });
		for (let i = 0; i < 40; i++) {
			turned({
				alpha: 33,
				beta: 95,
				gamma: 0,
				webkitCompassHeading: 270,
				webkitCompassAccuracy: 10
			});
		}
		expect(headingOf(sight.look!)).toBeCloseTo(90, 1);
		sight.stop();
	});
});
