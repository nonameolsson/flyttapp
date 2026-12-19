<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import DeviceSetup from '#lib/push/DeviceSetup.svelte';
	import ThemePicker from '#lib/theme/ThemePicker.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{m.device_title()} · {m.settings_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.device_title()}</h1>

<!-- This phone or computer: install and notifications. Acts at once. -->
<section class="card" id="device" aria-label={m.device_title()}>
	<DeviceSetup vapidPublicKey={data.vapidPublicKey} />
</section>

<!-- Colours for this device; light and dark still follow the device's setting. -->
<section class="card" id="theme">
	<ThemePicker current={data.theme} />
</section>
