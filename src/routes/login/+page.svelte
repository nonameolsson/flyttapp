<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let sent = $derived(form?.sent === true);
	let email = $derived(form?.email ?? '');
	let error = $derived(form?.error ?? (data.linkError ? m.login_error_link() : null));
</script>

<svelte:head>
	<title>{m.login_title()} · {m.app_name()}</title>
</svelte:head>

<main class="narrow">
	<h1>{m.app_name()}</h1>

	{#if !sent}
		<h2>{m.login_title()}</h2>
		<p>{m.login_intro()}</p>
		<form method="POST" action="?/password" use:enhance>
			<label>
				{m.login_email_label()}
				<input type="email" name="email" value={email} autocomplete="username" required />
			</label>
			<label>
				{m.login_password_label()}
				<input type="password" name="password" autocomplete="current-password" />
				<span class="muted small">{m.login_password_hint()}</span>
			</label>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<button type="submit">{m.login_with_password()}</button>
			<button type="submit" formaction="?/send" class="link">{m.login_send_link_instead()}</button>
		</form>
		<p>{m.login_no_account()} <a href={resolve('/signup')}>{m.signup_title()}</a></p>
	{:else}
		<p role="status">{m.login_link_sent({ email })}</p>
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
				<button type="submit">{m.login_verify_code()}</button>
			</form>
		</details>
		<p><a href={resolve('/login')} data-sveltekit-reload>{m.login_use_other_email()}</a></p>
	{/if}
</main>
