import { describe, expect, it, vi } from 'vitest';
import { showAppBadge } from './app-badge.ts';

describe('showAppBadge', () => {
	it('shows a count and clears at 0', async () => {
		const on = {
			setAppBadge: vi.fn(() => Promise.resolve()),
			clearAppBadge: vi.fn(() => Promise.resolve())
		};
		await showAppBadge(3, on);
		expect(on.setAppBadge).toHaveBeenCalledExactlyOnceWith(3);
		expect(on.clearAppBadge).not.toHaveBeenCalled();
		await showAppBadge(0, on);
		expect(on.clearAppBadge).toHaveBeenCalledOnce();
	});

	it('is silent where badges are missing or refused', async () => {
		await expect(showAppBadge(3, {})).resolves.toBeUndefined();
		const refused = { setAppBadge: () => Promise.reject(new Error('NotAllowedError')) };
		await expect(showAppBadge(3, refused)).resolves.toBeUndefined();
	});
});
