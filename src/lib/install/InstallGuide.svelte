<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { install } from './state.svelte.ts';
	import Steps from './Steps.svelte';
	import { installSteps } from './steps.ts';

	let busy = $state(false);
	let copied = $state(false);

	let method = $derived(install.method);

	async function prompt() {
		busy = true;
		try {
			await install.prompt();
		} finally {
			busy = false;
		}
	}

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(location.origin);
			copied = true;
		} catch {
			copied = false;
		}
	}
</script>

<!-- How to get Flyttapp onto this device's home screen, dock or app list. -->
<div class="install-guide">
	{#if method === 'installed'}
		<p>{m.install_installed()}</p>
	{:else if install.installed}
		<p role="status" class="success">{m.install_just_installed()}</p>
	{:else if method === 'prompt'}
		<p>{m.install_prompt_hint()}</p>
		<div class="push-actions">
			<button type="button" onclick={prompt} disabled={busy}>{m.install_prompt_button()}</button>
		</div>
	{:else if method === 'none'}
		<p>{m.install_none()}</p>
	{:else if method}
		<Steps steps={installSteps(method)} />
		{#if method === 'ios-other'}<p class="muted small">{m.install_ios_other_note()}</p>{/if}
		{#if method === 'open-in-browser'}
			<div class="push-actions">
				<button type="button" class="secondary" onclick={copyLink}>{m.install_copy_link()}</button>
			</div>
			{#if copied}<p role="status" class="success small">{m.install_copied()}</p>{/if}
		{/if}
	{/if}
</div>
