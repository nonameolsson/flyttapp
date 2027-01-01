<script lang="ts">
	// The camera over the page, reading one QR code after another (issue #379,
	// spec 7.19). The picture never leaves the phone, and the camera is off as soon
	// as this closes, the page is left or the app is in the background. A number
	// can always be typed instead: a label may be torn, or the cellar dark.
	import { onDestroy, tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { keepScreenOn } from '#lib/screen-on.ts';
	import type { ScanAnswer } from './answer.ts';
	import { codeReader, type ReadCode } from './code-reader.ts';

	let {
		title,
		aim,
		goLabel,
		onread,
		onnumber,
		onclosed
	}: {
		title: string;
		/** What to do, until something has been read. */
		aim: string;
		/** On the button beside the number. */
		goLabel: string;
		onread: (text: string) => ScanAnswer;
		onnumber: (typed: string) => ScanAnswer;
		onclosed?: () => void;
	} = $props();

	/** Between two looks at the picture. */
	const LOOK_MS = 160;
	/** A code still in the picture is read once; away this long, it counts again. */
	const AWAY_MS = 1500;

	type Problem = 'refused' | 'no_camera' | 'no_reader';
	const problemText: Record<Problem, () => string> = {
		refused: () => m.boxes_scan_refused(),
		no_camera: () => m.boxes_scan_no_camera(),
		no_reader: () => m.boxes_scan_no_reader()
	};

	let dialog = $state<HTMLDialogElement>();
	let video = $state<HTMLVideoElement>();
	let opened = $state(false);
	let running = $state(false);
	let problem = $state<Problem | null>(null);
	let answer = $state.raw<ScanAnswer | null>(null);
	/** Counts the answers, so that the same words twice are read out twice. */
	let answers = $state(0);
	let answeredAt = -Infinity;
	let typed = $state('');

	/** The phone's lamp, for a cellar or a van; null when the camera has none. */
	let lamp = $state<boolean | null>(null);
	$effect(() => {
		if (opened) return keepScreenOn();
	});

	let stream: MediaStream | null = null;
	let read: ReadCode | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Counts the starts, so that a camera that answers after a stop is turned off. */
	let run = 0;
	let last = { text: '', at: 0 };
	let opener: Element | null = null;

	/** Call it from a tap: the browser asks for the camera. */
	export async function open() {
		opener = document.activeElement;
		answer = null;
		typed = '';
		last = { text: '', at: 0 };
		opened = true;
		await tick();
		dialog?.showModal();
		void start();
	}

	export function close() {
		dialog?.close();
	}

	function stop() {
		run += 1;
		clearTimeout(timer);
		for (const track of stream?.getTracks() ?? []) track.stop();
		stream = null;
		running = false;
		lamp = null;
		if (video) video.srcObject = null;
	}

	async function start() {
		stop();
		problem = null;
		const mine = run;
		let found: MediaStream;
		try {
			found = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: {
					facingMode: { ideal: 'environment' },
					width: { ideal: 1280 },
					height: { ideal: 720 }
				}
			});
		} catch (cause) {
			if (mine !== run) return;
			const refused = cause instanceof DOMException && cause.name === 'NotAllowedError';
			problem = refused ? 'refused' : 'no_camera';
			return;
		}
		if (mine !== run || !video) {
			for (const track of found.getTracks()) track.stop();
			return;
		}
		stream = found;
		video.srcObject = found;
		try {
			await video.play();
		} catch {
			// Interrupted by a stop, or it starts by itself.
		}
		if (mine !== run) return;
		// Known only once the picture runs.
		if (hasLamp(found)) lamp = false;
		try {
			read ??= await codeReader();
		} catch {
			if (mine !== run) return;
			stop();
			problem = 'no_reader';
			return;
		}
		if (mine !== run) return;
		running = true;
		void look(mine);
	}

	/** `torch` is not among TypeScript's own names for a camera. */
	const hasLamp = (from: MediaStream) => {
		const can = from.getVideoTracks()[0]?.getCapabilities?.();
		return Boolean(can && 'torch' in can && can.torch);
	};

	async function switchLamp() {
		const track = stream?.getVideoTracks()[0];
		if (!track || lamp === null) return;
		const on = !lamp;
		const mine = run;
		try {
			await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
			if (mine === run) lamp = on;
		} catch {
			// It says it has one and will not light it: no button that does nothing.
			if (mine === run) lamp = null;
		}
	}

	async function look(mine: number) {
		let text: string | null = null;
		try {
			text = video && read ? await read(video) : null;
		} catch {
			// A picture that is not there yet: the next look tries again.
		}
		if (mine !== run) return;
		const now = Date.now();
		if (text) {
			const again = text === last.text && now - last.at < AWAY_MS;
			last = { text, at: now };
			if (!again) say(onread(text));
		}
		if (mine === run) timer = setTimeout(() => void look(mine), LOOK_MS);
	}

	function say(next: ScanAnswer) {
		answer = next;
		answers += 1;
		answeredAt = performance.now();
		// Felt in a hand that holds a box; an iPhone does not have it.
		navigator.vibrate?.(next.ok ? 80 : [60, 60, 60]);
		if (next.close) close();
	}

	/** The second half of a double tap would press what took the button's place. */
	const justAnswered = () => performance.now() - answeredAt < 400;

	function choose(act: () => ScanAnswer) {
		if (justAnswered()) return;
		say(act());
		document.getElementById('scan-number')?.focus({ preventScroll: true });
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!typed.trim()) return;
		const next = onnumber(typed.trim());
		if (next.ok) typed = '';
		say(next);
	}

	function undo() {
		if (justAnswered()) return;
		const text = answer?.undo?.();
		if (text === undefined) return;
		say({ ok: true, text });
		document.getElementById('scan-number')?.focus();
	}

	function onclose() {
		const closed = answer?.close;
		stop();
		opened = false;
		onclosed?.();
		// Unless the page has moved the focus to what was found.
		if (!closed && opener instanceof HTMLElement) opener.focus();
	}

	function onvisibilitychange() {
		if (!opened) return;
		if (document.visibilityState === 'hidden') stop();
		else if (!stream && problem === null) void start();
	}

	onDestroy(stop);
</script>

<svelte:document {onvisibilitychange} />
<svelte:window onpagehide={stop} />

<dialog bind:this={dialog} aria-labelledby="scan-title" {onclose}>
	{#if opened}
		<div class="top">
			<h2 id="scan-title">{title}</h2>
			<button type="button" class="secondary" onclick={close}>{m.boxes_scan_close()}</button>
		</div>
		{#if !problem}
			<div class="picture">
				<video bind:this={video} muted playsinline aria-hidden="true"></video>
				{#if running}<div class="aim" aria-hidden="true"></div>{/if}
				{#if lamp !== null}
					<button type="button" class="secondary lamp" aria-pressed={lamp} onclick={switchLamp}>
						{m.boxes_scan_lamp()}
					</button>
				{/if}
			</div>
		{/if}
		<div class="bottom">
			<div
				class="answer"
				class:quiet={problem && !answer}
				class:ok={answer?.ok}
				class:wrong={answer && !answer.ok}
			>
				<div class="said" role="status">
					{#key answers}
						{#if answer?.place}
							<p class="place">
								{#if answer.place.letter}
									<span class="room-letter">{answer.place.letter}</span>
								{/if}
								{answer.place.name}
							</p>
						{/if}
						<p>{answer?.text ?? (running ? aim : problem ? '' : m.boxes_scan_starting())}</p>
						{#if answer?.detail}<p class="detail">{answer.detail}</p>{/if}
					{/key}
				</div>
				{#if answer?.undo}
					<button type="button" class="link" onclick={undo}>{m.feed_undo()}</button>
				{/if}
				{#if answer?.choices}
					<div class="choices">
						{#each answer.choices as { label, act } (label)}
							<button type="button" class="secondary" onclick={() => choose(act)}>{label}</button>
						{/each}
					</div>
				{/if}
			</div>
			<form onsubmit={submit}>
				<label for="scan-number">{m.boxes_scan_number()}</label>
				<div class="line">
					<input
						id="scan-number"
						type="text"
						inputmode="numeric"
						autocomplete="off"
						maxlength="3"
						bind:value={typed}
					/>
					<button type="submit">{goLabel}</button>
				</div>
			</form>
		</div>
		{#if problem}
			<!-- Under the number, which is the way on without a camera. -->
			<div class="problem">
				<p role="alert">{problemText[problem]()}</p>
				<button type="button" class="secondary" onclick={start}>{m.boxes_scan_retry()}</button>
			</div>
		{/if}
	{/if}
</dialog>

<style>
	dialog {
		width: 100vw;
		height: 100dvh;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: none;
		overflow: auto;
		background: var(--color-surface);
		color: var(--color-text);
	}

	dialog[open] {
		display: flex;
		flex-direction: column;
	}

	/* As wide as the page's column on a computer. */
	@media (min-width: 48rem) {
		dialog {
			width: min(100vw, 44.5rem);
			margin-inline: auto;
		}

		dialog::backdrop {
			background: var(--color-shell);
			opacity: 0.6;
		}
	}

	.top,
	.bottom {
		padding: 0.6rem max(0.75rem, env(safe-area-inset-right)) 0.6rem
			max(0.75rem, env(safe-area-inset-left));
	}

	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding-top: max(0.6rem, env(safe-area-inset-top));
	}

	h2,
	p {
		margin: 0;
	}

	h2 {
		font-size: 1.2rem;
	}

	button,
	input {
		min-height: 2.75rem;
	}

	.picture {
		position: relative;
		flex: 1 1 12rem;
		min-height: 9rem;
		overflow: hidden;
		background: var(--color-shell);
	}

	video {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* Where to hold the code; it is read anywhere in the picture. */
	.aim {
		position: absolute;
		inset: 0;
		margin: auto;
		width: min(60%, 60vh, 18rem);
		aspect-ratio: 1;
		max-height: 80%;
		border: 3px solid var(--color-light);
		border-radius: var(--radius);
	}

	.lamp {
		position: absolute;
		right: max(0.75rem, env(safe-area-inset-right));
		bottom: 0.75rem;
		background: var(--color-surface);
		color: var(--color-text);
	}

	.lamp[aria-pressed='true'] {
		background: var(--color-light);
		border-color: var(--color-light);
		color: var(--color-light-ink);
	}

	@media (forced-colors: active) {
		.lamp[aria-pressed='true'] {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}

	.problem {
		display: grid;
		justify-items: start;
		gap: 0.75rem;
		padding: 0.75rem;
	}

	.bottom {
		display: grid;
		gap: 0.6rem;
		padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
	}

	/* As high from the start as most answers: the picture stays put. */
	.answer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 1rem;
		min-height: 6.5rem;
		padding: 0.4rem 0.6rem;
		border: 2px solid transparent;
		border-radius: var(--radius);
		font-size: 1.15rem;
		font-weight: 700;
	}

	/* Without a picture above it there is nothing to keep in place. */
	.quiet {
		display: none;
	}

	.said {
		flex: 1 1 10rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	/* Read at arm's length, with someone waiting at the door. */
	.place {
		font-size: 1.6rem;
		line-height: 1.25;
	}

	.place .room-letter {
		color: inherit;
	}

	.detail {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		font-size: 1rem;
		font-weight: 400;
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		flex: 1 0 100%;
		gap: 0.5rem;
		padding-block: 0.4rem;
	}

	.choices button {
		flex: 1 1 8rem;
	}

	.ok {
		background: var(--color-light);
		color: var(--color-light-ink);
	}

	.ok .link {
		color: inherit;
	}

	.wrong {
		border-color: currentcolor;
	}

	form {
		display: grid;
		gap: 0.3rem;
		margin: 0;
	}

	.line {
		display: flex;
		gap: 0.5rem;
	}

	.line input {
		flex: 1 1 6rem;
		min-width: 0;
		max-width: 12rem;
	}
</style>
