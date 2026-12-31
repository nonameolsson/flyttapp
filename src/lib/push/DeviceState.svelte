<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { PUBLIC_VAPID_PUBLIC_KEY } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { pushStatus, subscribe, type PushStatus } from './client.ts';

	/**
	 * Says whether this phone or computer gets notifications at all (spec 7.4),
	 * and turns them on right here when they are off. Every state has its own
	 * words, also while the browser is asked and when it does not answer.
	 */
	let status = $state<PushStatus | 'loading'>('loading');
	let busy = $state(false);
	let failed = $state(false);

	onMount(async () => {
		status = (await pushStatus(PUBLIC_VAPID_PUBLIC_KEY)).status;
	});

	async function turnOn() {
		busy = true;
		failed = false;
		try {
			status = await subscribe(PUBLIC_VAPID_PUBLIC_KEY!);
		} catch (err) {
			console.error(err);
			failed = true;
		} finally {
			busy = false;
		}
	}

	let line = $derived.by((): { text: string; link?: string } => {
		switch (status) {
			case 'loading':
				return { text: m.push_loading() };
			case 'on':
				return { text: m.device_state_on(), link: m.device_state_on_link() };
			case 'off':
				return { text: m.device_state_off() };
			case 'denied':
				return { text: m.device_state_denied(), link: m.device_state_denied_link() };
			case 'install':
				return { text: m.device_state_install(), link: m.device_state_install_link() };
			case 'unsupported':
				return { text: m.device_state_unsupported(), link: m.device_state_unsupported_link() };
			case 'unknown':
				return { text: m.device_state_unknown(), link: m.device_state_unknown_link() };
			case 'not_configured':
				return { text: m.push_not_configured() };
		}
	});
	let silent = $derived(!['loading', 'on', 'not_configured'].includes(status));
</script>

<div class="device-state" class:warning={silent} role="status">
	<p>
		{line.text}
		{#if line.link}<a href={resolve('/(app)/settings/device')}>{line.link}</a>{/if}
	</p>
	{#if status === 'off'}
		<button type="button" onclick={turnOn} disabled={busy}>{m.push_enable()}</button>
		{#if failed}<p class="error">{m.device_state_failed()}</p>{/if}
	{/if}
</div>

<style>
	.device-state {
		display: grid;
		justify-items: start;
		gap: 0.5rem;
	}

	p {
		margin: 0;
	}
</style>
