<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { isStandalone } from '#lib/install/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		Listener,
		ListenError,
		type ListenProblem,
		type StopReason
	} from '#lib/voice/listener.svelte.ts';
	import { canRecordWebm, type SoundFormat } from '#lib/voice/microphone.ts';
	import { beQuiet, canSpeak, say, unlockVoice } from '#lib/voice/speaker.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** What packing sounds like; nothing of the household's own is sent. */
	const TERMS = [
		'ny låda',
		'nästa låda',
		'ömtåligt',
		'tungt',
		'öppna först',
		'kök',
		'sovrum',
		'vardagsrum',
		'badrum',
		'hall',
		'förråd',
		'kastruller',
		'durkslag',
		'stekpannor'
	];

	let ready = $state(false);
	let webm = $state(false);
	let speaks = $state(false);
	let installed = $state(false);
	let format = $state<SoundFormat>('pcm');
	let answers = $state(true);

	const listener = new Listener({
		terms: TERMS,
		key: async () => {
			const response = await fetch(resolve('/(app)/admin/ai/voice/key'), { method: 'POST' });
			const { key, problem } = (await response.json().catch(() => ({}))) as {
				key?: string;
				problem?: string;
			};
			if (key) return key;
			throw new ListenError(problem === 'no_key' || problem === 'refused' ? problem : 'connection');
		},
		onphrase: () => void answer(),
		// The phone may lie on a table, where nobody reads that it stopped.
		onstopped: (why) => {
			if (answers && why !== 'hidden') void say(stopText[why](), voice());
		}
	});
	const on = $derived(listener.state === 'starting' || listener.state === 'listening');
	const now = $derived(listener.heard.settled + listener.heard.guess);
	/** The newest first, where it is seen without scrolling. */
	const phrases = $derived(listener.heard.phrases.map((text, i) => ({ text, i })).reverse());
	const voice = () => (getLocale() === 'en' ? 'en-US' : 'sv-SE');

	onMount(() => {
		webm = canRecordWebm();
		speaks = canSpeak();
		installed = isStandalone();
		ready = true;
		// Behind another app the phone turns the microphone off anyway.
		const hidden = () => {
			if (document.visibilityState === 'hidden') listener.stop('hidden');
		};
		document.addEventListener('visibilitychange', hidden);
		return () => {
			document.removeEventListener('visibilitychange', hidden);
			beQuiet();
			listener.close();
		};
	});

	function toggle() {
		if (listener.state === 'stopping') return;
		if (on) {
			beQuiet();
			return listener.stop();
		}
		if (answers) unlockVoice();
		void listener.start(getLocale() === 'en' ? 'en' : 'sv', format);
	}

	async function answer() {
		if (!answers || listener.state !== 'listening' || listener.muted) return;
		// Or the app would hear itself. Short, as nothing else is heard meanwhile.
		listener.mute(true);
		await say(m.voice_test_answer(), voice());
		listener.mute(false);
	}

	const stopText: Record<StopReason, () => string> = {
		quiet: () => m.voice_stopped_quiet(),
		hidden: () => m.voice_stopped_hidden(),
		limit: () => m.voice_stopped_limit()
	};

	const problemText: Record<ListenProblem, () => string> = {
		blocked: () => m.voice_blocked(),
		no_microphone: () => m.voice_no_microphone(),
		no_key: () => m.voice_test_no_key(),
		refused: () => m.voice_test_refused(),
		connection: () => m.voice_connection()
	};
	const number = (value: number, digits = 0) =>
		value.toLocaleString(getLocale(), {
			minimumFractionDigits: digits,
			maximumFractionDigits: digits
		});
</script>

<svelte:head>
	<title>{m.voice_test_title()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.voice_test_title()}</h1>
<p class="muted">{m.voice_test_intro()}</p>

<section class="card" aria-labelledby="voice-try">
	<h2 id="voice-try">{m.voice_test_try()}</h2>
	<p>{m.voice_test_say()}</p>
	<blockquote>{m.voice_test_example()}</blockquote>
	{#if !data.keySet}
		<p class="muted small">{m.voice_test_no_key()}</p>
	{/if}
	<button
		type="button"
		class:secondary={on}
		disabled={!ready || !data.keySet}
		aria-disabled={listener.state === 'stopping' || undefined}
		onclick={toggle}
	>
		{on ? m.speech_stop() : m.voice_test_start()}
	</button>
	<div class="state">
		<span role="status">
			{#if listener.state === 'starting'}{m.voice_starting()}
			{:else if listener.state === 'listening'}{listener.muted
					? m.voice_answering()
					: m.speech_listening()}
			{:else if listener.state === 'stopping'}{m.voice_stopping()}
			{:else if listener.stopped}{stopText[listener.stopped]()}{/if}
		</span>
		{#if now}<span class="now muted">{now}</span>{/if}
	</div>
	{#if listener.problem}
		<p class="error" role="alert">{problemText[listener.problem]()}</p>
	{/if}
	<p class="muted small">{m.voice_test_privacy()}</p>
</section>

<section class="card" aria-labelledby="voice-heard">
	<h2 id="voice-heard">{m.voice_test_heard()}</h2>
	{#if phrases.length === 0}
		<p class="muted">{m.voice_test_heard_nothing()}</p>
	{:else}
		<ol reversed>
			{#each phrases as { text, i } (i)}<li>{text}</li>{/each}
		</ol>
	{/if}
	<dl>
		<div>
			<dt>{m.voice_test_ready()}</dt>
			<dd class="figure">
				{listener.readyMs === null
					? '–'
					: m.voice_test_seconds({ seconds: number(listener.readyMs / 1000, 1) })}
			</dd>
		</div>
		<div>
			<dt>{m.voice_test_sent()}</dt>
			<dd class="figure">
				{m.voice_test_megabytes({ size: number(listener.sentBytes / 1_000_000, 2) })}
			</dd>
		</div>
		<div>
			<dt>{m.voice_test_opened_as()}</dt>
			<dd>{!ready ? '–' : installed ? m.voice_test_installed() : m.voice_test_browser()}</dd>
		</div>
	</dl>
</section>

<section class="card" aria-labelledby="voice-how">
	<h2 id="voice-how">{m.voice_test_settings()}</h2>
	<label class="check">
		<input type="checkbox" bind:checked={answers} disabled={!speaks || on} />
		{m.voice_test_answers()}
	</label>
	<fieldset disabled={on}>
		<legend>{m.voice_test_sound()}</legend>
		<label class="check">
			<input type="radio" name="format" value="pcm" bind:group={format} />
			{m.voice_test_sound_pcm()}
		</label>
		<label class="check">
			<input type="radio" name="format" value="webm" bind:group={format} disabled={!webm} />
			{webm ? m.voice_test_sound_webm() : m.voice_test_sound_webm_missing()}
		</label>
	</fieldset>
</section>

<style>
	blockquote {
		margin: 0 0 1rem;
		padding-left: 0.9rem;
		border-left: 2px solid var(--color-border);
		font-style: italic;
	}

	/* As high without words, so nothing moves when listening starts. */
	.state {
		min-height: 1lh;
		margin-block: 0.5rem;
		overflow-wrap: anywhere;
	}

	button[aria-disabled='true'] {
		opacity: 0.6;
	}

	ol {
		display: grid;
		gap: 0.4rem;
		margin: 0 0 1rem;
		padding-left: 1.5rem;
		overflow-wrap: anywhere;
	}

	.now {
		font-style: italic;
	}

	dl {
		margin: 0;
	}

	dl div {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding-block: 0.35rem;
	}

	dd {
		margin: 0;
		text-align: right;
	}

	fieldset {
		margin: 0.5rem 0 0;
		padding: 0;
		border: 0;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
		margin: 0;
	}
</style>
