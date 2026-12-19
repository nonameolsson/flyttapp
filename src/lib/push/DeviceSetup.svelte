<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { isMobile, unblockHelp, type Browser, type Os } from '#lib/device.ts';
	import InstallGuide from '#lib/install/InstallGuide.svelte';
	import { install } from '#lib/install/state.svelte.ts';
	import Steps from '#lib/install/Steps.svelte';
	import { unblockSteps } from '#lib/install/steps.ts';
	import {
		currentSubscription,
		pushSupport,
		saveSubscription,
		subscribe,
		unsubscribe
	} from './client.ts';

	/**
	 * Setting up the device in hand (spec 7.4): 1. put the app on the home
	 * screen, 2. turn on notifications and test them. Acts at once, unlike the
	 * settings form around it.
	 */
	type Props = {
		/** Null when push is not set up on the server. */
		vapidPublicKey: string | null;
	};
	let { vapidPublicKey }: Props = $props();

	type State = 'loading' | 'not_configured' | 'unsupported' | 'install' | 'denied' | 'off' | 'on';
	type TestResult = 'sent' | 'missing' | 'failed';

	let pushState = $state<State>('loading');
	let endpoint = $state('');
	let busy = $state(false);
	let failed = $state(false);
	let stillDenied = $state(false);
	let testResult = $state<TestResult | null>(null);

	let platform = $derived(install.platform);
	let method = $derived(install.method);
	let installDone = $derived(method === 'installed' || install.installed);
	// On a computer the browser receives notifications by itself; installing is a nicety.
	let installOptional = $derived(platform !== null && !isMobile(platform));

	const osNames: Record<Os, () => string> = {
		ios: () => m.device_os_ios(),
		android: () => m.device_os_android(),
		mac: () => m.device_os_mac(),
		desktop: () => m.device_os_desktop()
	};
	const browserNames: Record<Browser, () => string> = {
		safari: () => 'Safari',
		chrome: () => 'Chrome',
		edge: () => 'Edge',
		samsung: () => 'Samsung Internet',
		firefox: () => 'Firefox',
		inapp: () => m.device_browser_inapp(),
		other: () => m.device_browser_other()
	};

	async function check() {
		if (!vapidPublicKey) return (pushState = 'not_configured');
		const support = pushSupport();
		if (support !== 'supported') return (pushState = support);
		if (Notification.permission === 'denied') return (pushState = 'denied');
		try {
			const subscription = await currentSubscription();
			endpoint = subscription?.endpoint ?? '';
			pushState = subscription ? 'on' : 'off';
			// Keeps the server in step, e.g. if another member used this browser before.
			if (subscription) await saveSubscription(subscription);
		} catch (err) {
			console.error(err);
			pushState = 'off';
		}
	}

	onMount(check);

	async function run(action: () => Promise<void>) {
		busy = true;
		failed = false;
		testResult = null;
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
			endpoint = (await currentSubscription())?.endpoint ?? '';
		});
	const turnOff = () =>
		run(async () => {
			await unsubscribe();
			pushState = 'off';
			endpoint = '';
		});
	/** After the member changed the setting elsewhere; browsers apply it on reload. */
	const recheck = () =>
		run(async () => {
			await check();
			stillDenied = pushState === 'denied';
		});
</script>

<div class="device-setup">
	<p class="muted">{m.device_intro()}</p>
	{#if platform}
		<p class="muted small">
			{m.device_seen({ browser: browserNames[platform.browser](), os: osNames[platform.os]() })}
		</p>
	{/if}

	<ol class="setup-steps">
		<li class="setup-step">
			<h3>
				<span class="step-no">1</span>
				{installOptional ? m.device_step_install_desktop() : m.device_step_install()}
				{#if installDone}
					<span class="stamp good">{m.device_done()}</span>
				{:else if installOptional}
					<span class="badge">{m.device_optional()}</span>
				{/if}
			</h3>
			<InstallGuide />
			{#if installOptional && !installDone}
				<p class="muted small">{m.install_desktop_optional()}</p>
			{/if}
		</li>

		<li class="setup-step">
			<h3>
				<span class="step-no">2</span>
				{m.device_step_push()}
				{#if pushState === 'on'}<span class="stamp good">{m.device_on()}</span>{/if}
				{#if pushState === 'denied'}<span class="stamp">{m.device_blocked()}</span>{/if}
			</h3>

			{#if pushState === 'loading'}
				<p role="status" class="muted">{m.push_loading()}</p>
			{:else if pushState === 'not_configured'}
				<p>{m.push_not_configured()}</p>
			{:else if pushState === 'unsupported'}
				<p>{m.push_unsupported()}</p>
			{:else if pushState === 'install'}
				<p>{m.push_needs_install()}</p>
			{:else if pushState === 'denied'}
				<p>{m.push_denied()}</p>
				{#if platform}<Steps steps={unblockSteps(unblockHelp(platform, install.standalone))} />{/if}
				<div class="push-actions">
					<button type="button" class="secondary" onclick={recheck} disabled={busy}>
						{m.push_unblock_retry()}
					</button>
				</div>
				{#if stillDenied}<p role="status" class="muted small">{m.push_still_denied()}</p>{/if}
			{:else if pushState === 'off'}
				<p role="status">{m.push_off()}</p>
				<p class="muted small">{m.push_ask_hint()}</p>
				<div class="push-actions">
					<button type="button" onclick={turnOn} disabled={busy}>{m.push_enable()}</button>
				</div>
			{:else if pushState === 'on'}
				<p role="status">{m.push_on()}</p>
				<div class="push-actions">
					<!-- The test goes to this device only, so it proves this one works. -->
					<form
						method="POST"
						action="?/testPush"
						class="inline"
						use:enhance={() => {
							busy = true;
							failed = false;
							testResult = null;
							return async ({ result }) => {
								busy = false;
								const outcome =
									result.type === 'success' || result.type === 'failure'
										? (result.data?.testResult as TestResult | undefined)
										: undefined;
								testResult = outcome ?? 'failed';
								// The server had lost this device (e.g. the push service renewed it): save it again.
								if (testResult === 'missing') {
									const subscription = await currentSubscription();
									if (subscription) await saveSubscription(subscription);
								}
							};
						}}
					>
						<input type="hidden" name="endpoint" value={endpoint} />
						<button type="submit" disabled={busy}>{m.push_test()}</button>
					</form>
					<button type="button" class="secondary" onclick={turnOff} disabled={busy}>
						{m.push_disable()}
					</button>
				</div>
			{/if}

			{#if failed}<p class="error" role="alert">{m.error_generic()}</p>{/if}
			{#if testResult === 'sent'}
				<p role="status" class="success">{m.push_test_sent()}</p>
				<details class="test-help">
					<summary>{m.push_test_help_title()}</summary>
					<ul>
						<li>{m.push_test_help_focus()}</li>
						{#if platform?.os === 'ios'}<li>{m.push_test_help_ios()}</li>{/if}
						{#if platform?.os === 'android'}<li>{m.push_test_help_android()}</li>{/if}
						{#if platform?.os === 'mac'}<li>{m.push_test_help_mac()}</li>{/if}
						{#if platform?.os === 'desktop'}<li>{m.push_test_help_windows()}</li>{/if}
						<li>{m.push_test_help_quiet()}</li>
					</ul>
				</details>
			{/if}
			{#if testResult === 'missing'}<p role="status">{m.push_test_missing()}</p>{/if}
			{#if testResult === 'failed'}<p class="error" role="alert">{m.error_generic()}</p>{/if}
		</li>
	</ol>
</div>
