<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import {
		currentSubscription,
		pushSupport,
		saveSubscription,
		subscribe,
		unsubscribe
	} from './client.ts';

	type Props = {
		/** Null when push is not set up on the server. */
		vapidPublicKey: string | null;
		testResult: 'sent' | 'none' | 'failed' | null;
	};
	let { vapidPublicKey, testResult }: Props = $props();

	type State = 'loading' | 'not_configured' | 'unsupported' | 'install' | 'denied' | 'off' | 'on';
	let pushState = $state<State>('loading');
	let busy = $state(false);
	let failed = $state(false);

	onMount(async () => {
		if (!vapidPublicKey) return (pushState = 'not_configured');
		const support = pushSupport();
		if (support !== 'supported') return (pushState = support);
		if (Notification.permission === 'denied') return (pushState = 'denied');
		try {
			const subscription = await currentSubscription();
			pushState = subscription ? 'on' : 'off';
			// Keeps the server in step, e.g. if another member used this browser before.
			if (subscription) await saveSubscription(subscription);
		} catch (err) {
			console.error(err);
			pushState = 'off';
		}
	});

	async function run(action: () => Promise<void>) {
		busy = true;
		failed = false;
		try {
			await action();
		} catch (err) {
			console.error(err);
			failed = true;
		} finally {
			busy = false;
		}
	}

	const turnOn = () =>
		run(async () => {
			pushState = await subscribe(vapidPublicKey!);
		});
	const turnOff = () =>
		run(async () => {
			await unsubscribe();
			pushState = 'off';
		});
</script>

<!-- Lives inside the settings page's Notifications card; acts at once, unlike the form there. -->
<div class="push-device">
	<h3>{m.push_title()}</h3>
	<p class="muted">{m.push_intro()} {m.push_device_note()}</p>

	{#if pushState === 'loading'}
		<p role="status" class="muted">{m.push_loading()}</p>
	{:else if pushState === 'not_configured'}
		<p>{m.push_not_configured()}</p>
	{:else if pushState === 'unsupported'}
		<p>{m.push_unsupported()}</p>
	{:else if pushState === 'install'}
		<p>{m.push_ios_install()}</p>
	{:else if pushState === 'denied'}
		<p>{m.push_denied()}</p>
	{:else if pushState === 'on'}
		<p role="status">{m.push_on()}</p>
		<div class="push-actions">
			<button type="button" class="secondary" onclick={turnOff} disabled={busy}>
				{m.push_disable()}
			</button>
			<!-- A test only makes sense from a device that receives notifications. -->
			<form method="POST" action="?/testPush" use:enhance class="inline">
				<button type="submit" class="secondary">{m.push_test()}</button>
			</form>
		</div>
	{:else if pushState === 'off'}
		<p role="status">{m.push_off()}</p>
		<button type="button" onclick={turnOn} disabled={busy}>{m.push_enable()}</button>
	{/if}

	{#if failed}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	{#if testResult === 'sent'}<p role="status" class="success">{m.push_test_sent()}</p>{/if}
	{#if testResult === 'none'}<p role="status">{m.push_test_none()}</p>{/if}
	{#if testResult === 'failed'}<p class="error" role="alert">{m.error_generic()}</p>{/if}
</div>
