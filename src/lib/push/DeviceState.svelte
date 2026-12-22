<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { PUBLIC_VAPID_PUBLIC_KEY } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { pushStatus, type PushStatus } from './client.ts';

	/**
	 * One line that says whether this phone or computer gets notifications at
	 * all (spec 7.4), with the way to change it. Until the browser has answered,
	 * and when it cannot say, the line only says where they are turned on.
	 */
	let status = $state<PushStatus | null>(null);

	onMount(async () => {
		try {
			status = (await pushStatus(PUBLIC_VAPID_PUBLIC_KEY)).status;
		} catch (err) {
			console.error(err);
		}
	});

	let line = $derived.by(() => {
		switch (status) {
			case 'on':
				return { text: m.device_state_on(), link: m.device_state_on_link() };
			case 'off':
				return { text: m.device_state_off(), link: m.device_state_off_link() };
			case 'denied':
				return { text: m.device_state_denied(), link: m.device_state_denied_link() };
			case 'install':
				return { text: m.device_state_install(), link: m.device_state_install_link() };
			case 'unsupported':
				return { text: m.device_state_unsupported(), link: m.device_state_unsupported_link() };
			default:
				return { text: m.settings_alerts_device(), link: m.settings_alerts_device_link() };
		}
	});
	let silent = $derived(status !== null && status !== 'on' && status !== 'not_configured');
</script>

<p class={silent ? 'warning' : 'muted small'}>
	{line.text}
	<a href={resolve('/(app)/settings/device')}>{line.link}</a>
</p>
