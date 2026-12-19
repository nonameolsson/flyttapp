<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { EMAIL_CHANGE_HALF } from '#lib/email.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let form: HTMLFormElement | undefined = $state();
	let accessToken = $state('');
	let refreshToken = $state('');

	onMount(async () => {
		const params = new URLSearchParams(window.location.hash.slice(1));
		// Take the tokens out of the address bar and history straight away.
		history.replaceState(history.state, '', window.location.pathname);

		// The first of an email change's two links carries only a message.
		if (params.has('message') && !params.has('access_token')) {
			window.location.replace(EMAIL_CHANGE_HALF);
			return;
		}

		accessToken = params.get('access_token') ?? '';
		refreshToken = params.get('refresh_token') ?? '';
		if (!accessToken || !refreshToken) {
			window.location.replace('/login?error=link');
			return;
		}

		await tick();
		form?.submit();
	});
</script>

<svelte:head>
	<title>{m.login_title()} · {m.app_name()}</title>
</svelte:head>

<main class="narrow door open">
	<!-- The link opens the door while the session is set up. -->
	<div class="door-leaf" aria-hidden="true"></div>
	<h1>{m.app_name()}</h1>
	<p role="status">{m.confirm_signing_in()}</p>
	<form method="POST" action="?/session" bind:this={form} hidden>
		<input type="hidden" name="access_token" value={accessToken} />
		<input type="hidden" name="refresh_token" value={refreshToken} />
		<input type="hidden" name="next" value={data.next} />
	</form>
</main>
