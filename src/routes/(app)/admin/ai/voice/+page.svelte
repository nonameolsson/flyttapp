<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { isStandalone } from '#lib/install/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Listener, ListenError, type ListenProblem } from '#lib/voice/listener.svelte.ts';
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
		onphrase: (phrase) => void answer(phrase)
	});
	const on = $derived(listener.state === 'starting' || listener.state === 'listening');
	const now = $derived(listener.heard.settled + listener.heard.guess);

	onMount(() => {
		webm = canRecordWebm();
		speaks = canSpeak();
		installed = isStandalone();
		ready = true;
		// Behind another app the phone turns the microphone off anyway.
		const hidden = () => {
			if (document.visibilityState === 'hidden') listener.stop();
		};
		document.addEventListener('visibilitychange', hidden);
		return () => {
			document.removeEventListener('visibilitychange', hidden);
			beQuiet();
			listener.close();
		};
	});

	function toggle() {
		if (on) {
			beQuiet();
			return listener.stop();
		}
		if (answers) unlockVoice();
		void listener.start(getLocale() === 'en' ? 'en' : 'sv', format);
	}

	let talking = 0;
	async function answer(phrase: string) {
		if (!answers || listener.state !== 'listening') return;
		// Or the app would hear itself.
		talking += 1;
		listener.mute(true);
		await say(phrase, getLocale() === 'en' ? 'en-US' : 'sv-SE');
		talking -= 1;
		if (talking === 0) listener.mute(false);
	}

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
		disabled={!ready || !data.keySet || listener.state === 'stopping'}
		onclick={toggle}
	>
		{on ? m.speech_stop() : m.voice_test_start()}
	</button>
	<p class="state" role="status">
		{#if listener.state === 'starting'}{m.voice_starting()}
		{:else if listener.state === 'listening'}{m.speech_listening()}
		{:else if listener.state === 'stopping'}{m.voice_stopping()}{/if}
	</p>
	{#if listener.problem}
		<p class="error" role="alert">{problemText[listener.problem]()}</p>
	{/if}
	<p class="muted small">{m.voice_test_privacy()}</p>
</section>

<section class="card" aria-labelledby="voice-heard">
	<h2 id="voice-heard">{m.voice_test_heard()}</h2>
	{#if listener.heard.phrases.length === 0 && !now}
		<p class="muted">{m.voice_test_heard_nothing()}</p>
	{:else}
		<ol>
			{#each listener.heard.phrases as phrase, i (i)}<li>{phrase}</li>{/each}
			{#if now}<li class="now muted">{now}</li>{/if}
		</ol>
	{/if}
	<dl>
		<div>
			<dt>{m.voice_test_ready()}</dt>
			<dd>
				{listener.readyMs === null
					? '–'
					: m.voice_test_seconds({ seconds: number(listener.readyMs / 1000, 1) })}
			</dd>
		</div>
		<div>
			<dt>{m.voice_test_sent()}</dt>
			<dd>{m.voice_test_megabytes({ size: number(listener.sentBytes / 1_000_000, 2) })}</dd>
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
