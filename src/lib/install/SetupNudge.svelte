<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { PUBLIC_VAPID_PUBLIC_KEY } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { isMobile } from '#lib/device.ts';
	import { pushSupport, subscribe } from '#lib/push/client.ts';
	import { install } from './state.svelte.ts';

	/**
	 * A slip on the feed that offers the next setup step for this device:
	 * adding the app to the home screen on a phone, then turning on
	 * notifications (spec 7.4). "Not now" hides it on this device for a while.
	 */

	const SNOOZE_DAYS = 30;
	type Kind = 'install' | 'push';

	let snoozed = $state<Record<Kind, boolean>>({ install: true, push: true });
	let canAskPush = $state(false);
	let busy = $state(false);
	/** What happened when the member answered the permission dialog from here. */
	let pushResult = $state<'on' | 'denied' | 'failed' | null>(null);

	const key = (kind: Kind) => `flyttapp:nudge:${kind}`;

	function isSnoozed(kind: Kind): boolean {
		try {
			const at = Number(localStorage.getItem(key(kind)));
			return at > 0 && Date.now() - at < SNOOZE_DAYS * 24 * 60 * 60 * 1000;
		} catch {
			return false;
		}
	}

	function snooze(kind: Kind) {
		snoozed[kind] = true;
		try {
			localStorage.setItem(key(kind), String(Date.now()));
		} catch {
			// Private mode: it shows again next visit, which is fine.
		}
	}

	onMount(() => {
		snoozed = { install: isSnoozed('install'), push: isSnoozed('push') };
		// Only offer the permission dialog while the browser has never asked.
		canAskPush =
			Boolean(PUBLIC_VAPID_PUBLIC_KEY) &&
			pushSupport() === 'supported' &&
			Notification.permission === 'default';
	});

	let kind = $derived.by<Kind | null>(() => {
		const platform = install.platform;
		if (!platform) return null;
		const installed = install.method === 'installed' || install.installed;
		if (isMobile(platform) && !installed && !snoozed.install) return 'install';
		// On iPhone and iPad, notifications only work in the installed app.
		if ((canAskPush || pushResult) && !snoozed.push) return 'push';
		return null;
	});

	async function installNow() {
		busy = true;
		try {
			await install.prompt();
		} finally {
			busy = false;
		}
	}

	async function pushNow() {
		busy = true;
		try {
			pushResult = await subscribe(PUBLIC_VAPID_PUBLIC_KEY!);
		} catch (err) {
			console.error(err);
			pushResult = 'failed';
		} finally {
			busy = false;
			// Asked once: the settings page shows where it stands from here.
			canAskPush = false;
		}
	}
</script>

{#if kind}
	<aside class="nudge" aria-labelledby="nudge-title">
		<span class="nudge-stub"><img src="/icons/icon-192.png" alt="" width="40" height="40" /></span>
		<div class="nudge-body">
			{#if kind === 'install'}
				<p id="nudge-title" class="nudge-title">{m.nudge_install_title()}</p>
				<p>
					{install.platform?.os === 'ios' ? m.nudge_install_body_ios() : m.nudge_install_body()}
				</p>
				<div class="nudge-actions">
					{#if install.method === 'prompt'}
						<button type="button" onclick={installNow} disabled={busy}>{m.nudge_install()}</button>
					{:else}
						<a class="button" href="{resolve('/(app)/settings')}#device">{m.nudge_show_how()}</a>
					{/if}
					<button type="button" class="link" onclick={() => snooze('install')}>
						{m.nudge_dismiss()}
					</button>
				</div>
			{:else if pushResult}
				<p id="nudge-title" class="nudge-title">{m.nudge_push_title()}</p>
				{#if pushResult === 'on'}
					<p role="status" class="success">{m.push_on()}</p>
				{:else}
					<p role="status">{pushResult === 'denied' ? m.nudge_push_denied() : m.error_generic()}</p>
				{/if}
				<div class="nudge-actions">
					{#if pushResult !== 'on'}
						<a class="button secondary" href="{resolve('/(app)/settings')}#device">
							{m.nudge_show_how()}
						</a>
					{/if}
					<button type="button" class="link" onclick={() => snooze('push')}>
						{m.nudge_close()}
					</button>
				</div>
			{:else}
				<p id="nudge-title" class="nudge-title">{m.nudge_push_title()}</p>
				<p>{m.nudge_push_body()}</p>
				<div class="nudge-actions">
					<button type="button" onclick={pushNow} disabled={busy}>{m.nudge_enable()}</button>
					<button type="button" class="link" onclick={() => snooze('push')}>
						{m.nudge_dismiss()}
					</button>
				</div>
			{/if}
		</div>
	</aside>
{/if}
