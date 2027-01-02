import type { ActionResult } from '$app/forms';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({
	page: { data: {} },
	/** Reloads waiting for their answer; `true` puts new data on the page. */
	reloads: [] as ((applied: boolean) => void)[]
}));
vi.mock('$app/state', () => ({ page: app.page }));
vi.mock('$app/navigation', () => ({
	refreshAll: () =>
		new Promise<void>((resolve) =>
			app.reloads.push((applied) => {
				if (applied) app.page.data = {};
				resolve();
			})
		)
}));

const { kept, Optimistic, saveFailure } = await import('./optimistic.svelte.ts');

type Options = Parameters<InstanceType<typeof Optimistic<string>>['submit']>[0];

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Taps a form's button: what `use:enhance` does, with the answer given by hand. */
function tap(changes: InstanceType<typeof Optimistic<string>>, options: Options) {
	const cancel = vi.fn();
	const input = { formData: new FormData(), cancel } as never;
	const state = { sent: false, cancel };
	const callback = Promise.resolve(changes.submit(options)(input)).then((answer) => {
		state.sent = cancel.mock.calls.length === 0;
		return answer;
	});
	const update = vi.fn(() => Promise.resolve());
	const answer = async (result: Partial<ActionResult>) => {
		await (
			await callback
		)?.({ result, update } as never);
		await settle();
	};
	return { state, answer, update };
}

const to = (value: string) => () => () => value;
const success = { type: 'success' as const, status: 200, data: {} };
const failure = { type: 'failure' as const, status: 500 };

beforeEach(() => {
	app.reloads.length = 0;
	saveFailure.clear();
});

describe('Optimistic', () => {
	it('offers to try again until the same thing is changed anew', async () => {
		const changes = new Optimistic<string>();
		const first = tap(changes, { key: 'a', change: to('saved'), retry: true });
		await first.answer(failure);
		expect(saveFailure.current?.retry).toBeTypeOf('function');

		tap(changes, { key: 'b', change: to('saved') });
		expect(saveFailure.current).not.toBeNull();
		tap(changes, { key: 'a', change: to('applied') });
		expect(saveFailure.current).toBeNull();
	});

	it('offers no retry for a change that did not ask for it', async () => {
		const { answer } = tap(new Optimistic<string>(), { key: 'a', change: to('saved') });
		await answer(failure);
		expect(saveFailure.current?.retry).toBeUndefined();
	});

	it('shows a change at the tap and keeps it until fresh data is on the page', async () => {
		const changes = new Optimistic<string>();
		const { answer } = tap(changes, { key: 'a', change: to('saved') });
		expect(changes.over('a', 'new')).toBe('saved');
		expect(changes.over('b', 'new')).toBe('new');

		await answer(success);
		expect(changes.over('a', 'new')).toBe('saved');
		app.reloads[0](true);
		await settle();
		expect(changes.has('a')).toBe(false);
	});

	it('takes a failed change back and says so', async () => {
		const changes = new Optimistic<string>();
		const onfailed = vi.fn();
		const { answer } = tap(changes, {
			key: 'a',
			change: to('saved'),
			onfailed,
			failed: () => 'Not saved'
		});
		await answer(failure);
		expect(changes.over('a', 'new')).toBe('new');
		expect(onfailed).toHaveBeenCalledOnce();
		expect(saveFailure.current?.text).toBe('Not saved');
	});

	it('takes back a change made offline, without leaving the page', async () => {
		const changes = new Optimistic<string>();
		const { answer, update } = tap(changes, { key: 'a', change: to('saved') });
		await answer({ type: 'error', error: { message: 'Failed to fetch' } as never });
		expect(changes.over('a', 'new')).toBe('new');
		expect(update).not.toHaveBeenCalled();
	});

	it('sends changes to the same thing one at a time, others at once', async () => {
		const changes = new Optimistic<string>();
		const save = tap(changes, { key: 'a', change: to('saved') });
		const undo = tap(changes, { key: 'a', change: to('new') });
		const other = tap(changes, { key: 'b', change: to('saved') });
		await settle();
		expect(changes.over('a', '')).toBe('new');
		expect([save.state.sent, undo.state.sent, other.state.sent]).toEqual([true, false, true]);
		await save.answer(success);
		expect(undo.state.sent).toBe(true);
	});

	it('does not send an undo whose change was never saved, nor call it a failure', async () => {
		const changes = new Optimistic<string>();
		let saved = false;
		const save = tap(changes, { key: 'a', change: to('saved'), onsaved: () => (saved = true) });
		const undo = tap(changes, { key: 'a', change: to('new'), before: () => saved });
		await save.answer(failure);
		expect(undo.state.cancel).toHaveBeenCalled();
		expect(changes.has('a')).toBe(false);
		expect(saveFailure.current).toBeNull();
	});

	it('says that each failed when two new things under one key do', async () => {
		const changes = new Optimistic<string>();
		const failed = [vi.fn(), vi.fn()];
		const one = tap(changes, { key: ['a', 'n1'], change: to('one'), onfailed: failed[0] });
		const two = tap(changes, { key: ['a', 'n2'], change: to('two'), onfailed: failed[1] });
		await one.answer(failure);
		await two.answer(failure);
		expect(failed[0]).toHaveBeenCalledOnce();
		expect(failed[1]).toHaveBeenCalledOnce();
	});

	it('waits for a new reload when its own was dropped', async () => {
		const changes = new Optimistic<string>();
		const { answer } = tap(changes, { key: 'a', change: to('saved') });
		await answer(success);
		app.reloads[0](false);
		await settle();
		expect(changes.over('a', 'new')).toBe('saved');
		app.reloads[1](true);
		await settle();
		expect(changes.has('a')).toBe(false);
	});

	it('lets the newest of several reloads settle them all', async () => {
		const changes = new Optimistic<string>();
		const a = tap(changes, { key: 'a', change: to('saved') });
		const b = tap(changes, { key: 'b', change: to('saved') });
		await a.answer(success);
		await b.answer(success);
		app.reloads[0](false);
		await settle();
		expect(changes.has('a')).toBe(true);
		app.reloads[1](true);
		await settle();
		expect([changes.has('a'), changes.has('b')]).toEqual([false, false]);
	});
});

describe('kept', () => {
	async function send(result: Partial<ActionResult>, options?: Parameters<typeof kept>[0]) {
		const update = vi.fn(() => Promise.resolve());
		const answer = await kept(options)({} as never);
		await answer?.({ result, update } as never);
		return update;
	}

	it('keeps the page and what was typed when the request got no answer', async () => {
		const [after, settled] = [vi.fn(), vi.fn()];
		const update = await send(
			{ type: 'error', error: { status: 500, message: 'offline' } },
			{ after, settled }
		);
		expect(update).not.toHaveBeenCalled();
		expect(after).not.toHaveBeenCalled();
		expect(settled).toHaveBeenCalledOnce();
		expect(saveFailure.current).not.toBeNull();
	});

	it('shows any other answer as usual, and takes the slip away', async () => {
		saveFailure.show('not saved');
		const [after, settled] = [vi.fn(), vi.fn()];
		const update = await send(success, { reset: false, after, settled });
		expect(update).toHaveBeenCalledWith({ reset: false, navigate: true });
		expect(after).toHaveBeenCalledWith('success');
		expect(settled).toHaveBeenCalledOnce();
		expect(saveFailure.current).toBeNull();
	});

	it('passes on what a refusal said', async () => {
		const after = vi.fn();
		const data = { line: 'movers', problem: 'changed' };
		await send({ type: 'failure', status: 400, data }, { after });
		expect(after).toHaveBeenCalledWith('failure', data);
	});
});
