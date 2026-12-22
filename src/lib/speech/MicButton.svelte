<script lang="ts">
	// A microphone button for a text field (issue #196), shown only where the
	// browser can listen. The field's own page holds the Dictation and puts the
	// words in the text.
	import { onMount } from 'svelte';
	import { isAppleMobile } from '#lib/device.ts';
	import { isStandalone } from '#lib/install/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import SpeechHandling from './SpeechHandling.svelte';
	import { speechRecognition, type Dictation, type DictationProblem } from './dictation.svelte.ts';

	type Props = {
		dictation: Dictation;
		/** The id of the line that says how to talk instead of type, for the field's description. */
		helpId: string;
		disabled?: boolean;
		/** The first thing to press on the page's form, so it carries the main colour. */
		lead?: boolean;
		/** The text field, which takes the focus when the button has to go. */
		field?: HTMLElement;
		/** The id of a line on the page that says where the sound goes, instead of the button's own. */
		privacyId?: string;
	};
	let { dictation, helpId, disabled = false, lead = false, field, privacyId }: Props = $props();
	const uid = $props.id();
	let button = $state<HTMLButtonElement>();
	/** Whether there is a button is known, so the other way need not be told for nothing. */
	let checked = $state(false);

	// Before the button leaves the page: afterwards the focus is already lost.
	$effect.pre(() => {
		if (!dictation.available && button && document.activeElement === button) field?.focus();
	});

	const problemText: Record<DictationProblem, () => string> = {
		blocked: () => m.speech_blocked(),
		unsupported: () => m.speech_unsupported(),
		failed: () => m.speech_failed()
	};

	onMount(() => {
		dictation.setup(
			speechRecognition(window, {
				ios: isAppleMobile(navigator.userAgent, navigator.maxTouchPoints),
				standalone: isStandalone()
			})
		);
		checked = true;
		return () => dictation.finish();
	});

	function toggle() {
		if (dictation.listening) dictation.stop();
		else dictation.start(getLocale() === 'en' ? 'en-US' : 'sv-SE');
	}
</script>

<!-- Without a button there is still the microphone on a phone's keyboard. -->
{#if checked && !dictation.available && !dictation.problem}
	<p class="muted small keyboard" id={helpId}>{m.speech_help()}</p>
{/if}
{#if dictation.available}
	<div class="talk">
		<!-- Pressing it keeps the focus in the field: leaving the field can save it. -->
		<button
			type="button"
			class:secondary={!lead || dictation.listening}
			class:listening={dictation.listening}
			aria-describedby={privacyId ?? `${uid}-privacy`}
			{disabled}
			bind:this={button}
			onmousedown={(event) => event.preventDefault()}
			onclick={toggle}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true">
				{#if dictation.listening}
					<path d="M4 4h8v8H4z" />
				{:else}
					<path
						d="M8 1a2.2 2.2 0 0 0-2.2 2.2v4a2.2 2.2 0 0 0 4.4 0v-4A2.2 2.2 0 0 0 8 1Zm-4.5 6a.7.7 0 0 1 1.4 0 3.1 3.1 0 0 0 6.2 0 .7.7 0 0 1 1.4 0 4.5 4.5 0 0 1-3.8 4.4v1.9h1.6a.7.7 0 0 1 0 1.4H5.7a.7.7 0 0 1 0-1.4h1.6v-1.9A4.5 4.5 0 0 1 3.5 7Z"
					/>
				{/if}
			</svg>
			{dictation.listening ? m.speech_stop() : m.speech_start()}
		</button>
		<!-- Below the button and always as high, so nothing moves under the finger while talking. -->
		{#if dictation.listening}
			<div class="interim" aria-hidden="true"><p>{dictation.interim}</p></div>
		{/if}
		{#if !privacyId}
			<p class="muted small" id="{uid}-privacy">{m.speech_privacy_short()}</p>
			<SpeechHandling />
		{/if}
	</div>
{/if}
<p class="visually-hidden" role="status">{dictation.listening ? m.speech_listening() : ''}</p>
{#if dictation.problem}
	<p class="error small" role="alert">{problemText[dictation.problem]()}</p>
{/if}

<style>
	p {
		margin: 0;
	}

	/* A computer's keyboard has no microphone to press. */
	@media (hover: hover) and (pointer: fine) {
		.keyboard {
			display: none;
		}
	}

	/* Words the browser may still change; the latest two lines of them. */
	.interim {
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		height: 2lh;
		overflow: hidden;
		color: var(--color-muted);
		font-style: italic;
		overflow-wrap: anywhere;
	}

	.talk {
		display: grid;
		gap: 0.35rem;
	}

	/* From the top while it fits; the start gives way when it does not. */
	.interim p {
		margin-bottom: auto;
	}

	button {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		gap: 0.5rem;
		min-height: 2.75rem;
	}

	svg {
		width: 1.1rem;
		height: 1.1rem;
		fill: currentColor;
	}

	button.listening {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}
</style>
