<script lang="ts">
	// A microphone button for a text field (issue #196), shown only where the
	// browser can listen. The field's own page holds the Dictation and puts the
	// words in the text.
	import { onMount } from 'svelte';
	import { isAppleMobile } from '#lib/device.ts';
	import { isStandalone } from '#lib/install/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { speechRecognition, type Dictation, type DictationProblem } from './dictation.svelte.ts';

	type Props = {
		dictation: Dictation;
		/** The id of the line that says how to talk instead of type, for the field's description. */
		helpId: string;
		disabled?: boolean;
	};
	let { dictation, helpId, disabled = false }: Props = $props();
	const uid = $props.id();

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
		return () => dictation.finish();
	});

	function toggle() {
		if (dictation.listening) dictation.stop();
		else dictation.start(getLocale() === 'en' ? 'en-US' : 'sv-SE');
	}
</script>

<!-- The keyboard's own microphone works everywhere, also where there is no button. -->
<p class="muted small" id={helpId}>{m.speech_help()}</p>
{#if dictation.interim}
	<p class="interim" aria-hidden="true">{dictation.interim}</p>
{/if}
{#if dictation.available}
	<div class="talk">
		<!-- Pressing it keeps the focus in the field: leaving the field can save it. -->
		<button
			type="button"
			class="secondary"
			class:listening={dictation.listening}
			aria-describedby="{uid}-privacy"
			{disabled}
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
		<p class="muted small" id="{uid}-privacy">{m.speech_privacy()}</p>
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

	/* Words the browser may still change. */
	.interim {
		color: var(--color-muted);
		font-style: italic;
		overflow-wrap: anywhere;
	}

	.talk {
		display: grid;
		gap: 0.35rem;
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
