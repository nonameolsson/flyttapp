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

<section class="card">
	<h2>{m.push_title()}</h2>
	<p class="muted">{m.push_intro()}</p>

	{#if pushState === 'not_configured'}
		<p>{m.push_not_configured()}</p>
	{:else if pushState === 'unsupported'}
		<p>{m.push_unsupported()}</p>
	{:else if pushState === 'install'}
		<p>{m.push_ios_install()}</p>
	{:else if pushState === 'denied'}
		<p>{m.push_denied()}</p>
	{:else if pushState === 'on'}
		<p role="status">{m.push_on()}</p>
		<button type="button" class="secondary" onclick={turnOff} disabled={busy}>
			{m.push_disable()}
		</button>
	{:else if pushState === 'off'}
		<p role="status">{m.push_off()}</p>
		<button type="button" onclick={turnOn} disabled={busy}>{m.push_enable()}</button>
	{/if}

	{#if failed}<p class="error" role="alert">{m.error_generic()}</p>{/if}

	{#if vapidPublicKey}
		<form method="POST" action="?/testPush" use:enhance>
			<button type="submit" class="secondary">{m.push_test()}</button>
		</form>
		{#if testResult === 'sent'}<p role="status" class="success">{m.push_test_sent()}</p>{/if}
		{#if testResult === 'none'}<p role="status">{m.push_test_none()}</p>{/if}
		{#if testResult === 'failed'}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	{/if}
</section>
