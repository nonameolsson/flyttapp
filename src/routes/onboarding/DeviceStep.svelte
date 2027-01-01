<script lang="ts">
	import { onMount } from 'svelte';
	import { PUBLIC_VAPID_PUBLIC_KEY } from '$app/env/public';
	import { isMobile } from '#lib/device.ts';
	import InstallGuide from '#lib/install/InstallGuide.svelte';
	import { install } from '#lib/install/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { pushSupport, subscribe, type PushSupport } from '#lib/push/client.ts';

	/**
	 * The wizard's device step: add the app to the home screen on a phone,
	 * then turn on notifications (spec 7.4). Both can wait; Settings > Enhet
	 * has them too. Once shown here, the feed's setup slip does not offer them
	 * again for a while.
	 */

	/** What notifications are good for, where the household is now. */
	let { why = m.nudge_push_body() }: { why?: string } = $props();

	let support = $state<PushSupport | null>(null);
	let permission = $state<NotificationPermission>('default');
	let busy = $state(false);
	let result = $state<'on' | 'denied' | 'failed' | null>(null);

	const showInstall = $derived(
		install.platform !== null &&
			isMobile(install.platform) &&
			install.method !== 'installed' &&
			!install.installed
	);

	onMount(() => {
		support = PUBLIC_VAPID_PUBLIC_KEY ? pushSupport() : 'unsupported';
		if (support === 'supported') permission = Notification.permission;
		// The same keys as the feed's setup slip (SetupNudge), so it waits.
		try {
			const now = String(Date.now());
			localStorage.setItem('flyttapp:nudge:install', now);
			localStorage.setItem('flyttapp:nudge:push', now);
		} catch {
			// Private mode: the slip may show once more, which is fine.
		}
	});

	async function turnOn() {
		busy = true;
		try {
			result = await subscribe(PUBLIC_VAPID_PUBLIC_KEY!);
		} catch (err) {
			console.error(err);
			result = 'failed';
		} finally {
			busy = false;
		}
	}
</script>

<div class="device">
	{#if showInstall}
		<section class="part" aria-labelledby="device-install">
			<h2 id="device-install">{m.nudge_install_title()}</h2>
			<InstallGuide />
		</section>
	{/if}

	<section class="part" aria-label={m.onboarding_device_push()}>
		<!-- Alone on the step, the step's own title says it. -->
		{#if showInstall}<h2>{m.onboarding_device_push()}</h2>{/if}
		{#if support === null}
			<p class="muted">{why}</p>
		{:else if support === 'install'}
			<p>{m.push_needs_install()}</p>
		{:else if support === 'unsupported'}
			<p class="muted">{m.push_unsupported()}</p>
		{:else if result === 'on' || (result === null && permission === 'granted')}
			<p role="status" class="success">{m.push_on()}</p>
		{:else if result === 'denied' || permission === 'denied'}
			<p role="status">{m.nudge_push_denied()}</p>
		{:else if result === 'failed'}
			<p role="status" class="error">{m.error_generic()}</p>
		{:else}
			<p>{why}</p>
			<button type="button" class="secondary" onclick={turnOn} disabled={busy}>
				{m.onboarding_device_push_on()}
			</button>
		{/if}
	</section>
</div>

<style>
	.device {
		display: grid;
		gap: 1rem;
	}

	.part {
		display: grid;
		gap: 0.5rem;
		justify-items: start;
	}

	.part + .part {
		padding-top: 1rem;
		border-top: 2px dashed var(--color-border);
	}

	.part p {
		margin: 0;
	}

	h2 {
		margin: 0;
		font-size: 0.95rem;
	}
</style>
