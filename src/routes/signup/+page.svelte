<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();

	let sent = $derived(form?.sent === true);
	let email = $derived(form?.email ?? '');
	let error = $derived(form?.error ?? null);
</script>

<svelte:head>
	<title>{m.signup_title()} · {m.app_name()}</title>
</svelte:head>

<main class="narrow door">
	<h1>{m.app_name()}</h1>

	{#if !sent}
		<h2>{m.signup_title()}</h2>
		<p>{m.signup_intro()}</p>
		<form method="POST" action="?/send" use:enhance>
			<label>
				{m.login_email_label()}
				<input type="email" name="email" value={email} autocomplete="email" required />
			</label>
			<p class="muted small">
				{m.signup_privacy_note()}
				<a href={resolve('/privacy')}>{m.signup_privacy_link()}</a>
			</p>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<button type="submit">{m.signup_submit()}</button>
		</form>
		<p>{m.signup_have_account()} <a href={resolve('/login')}>{m.login_title()}</a></p>
	{:else}
		<p role="status">{m.signup_sent({ email })}</p>
		<details open={Boolean(form?.error)}>
			<summary>{m.login_have_code()}</summary>
			<form method="POST" action="?/verify" use:enhance>
				<input type="hidden" name="email" value={email} />
				<label>
					{m.login_code_label()}
					<input
						name="code"
						inputmode="numeric"
						autocomplete="one-time-code"
						pattern="[0-9 ]*"
						required
					/>
				</label>
				{#if error}<p class="error" role="alert">{error}</p>{/if}
				<button type="submit">{m.signup_verify_code()}</button>
			</form>
		</details>
		<p><a href={resolve('/signup')} data-sveltekit-reload>{m.login_use_other_email()}</a></p>
	{/if}
</main>
