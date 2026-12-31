<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { formatNumber } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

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
		{#if data.wishes}
			<div class="search">
				<p class="search-label" id="search-label">{m.signup_search_label()}</p>
				<ul aria-labelledby="search-label">
					{#if data.wishes.town}<li class="carbon">{data.wishes.town}</li>{/if}
					<li>
						{m.welcome_say_rooms()}
						<span class="carbon">
							{data.wishes.roomsMin === 1
								? m.welcome_room_one()
								: m.listing_rooms({ rooms: String(data.wishes.roomsMin) })}
						</span>
					</li>
					<li>
						{m.welcome_say_rent()}
						<span class="carbon">{formatNumber(data.wishes.rentMax)} {m.welcome_rent_unit()}</span>
					</li>
				</ul>
				<a href={resolve('/welcome')}>{m.signup_search_change()}</a>
			</div>
		{/if}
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

<style>
	/* What was filled in on the public page, on a slip above the form. */
	.search {
		margin-bottom: 1rem;
		padding: 0.55rem 0.75rem;
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.search-label {
		margin: 0;
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	.search ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0 0.75rem;
		margin: 0.15rem 0 0;
		padding: 0;
		list-style: none;
	}

	.search li {
		margin: 0;
	}

	.search .carbon {
		overflow-wrap: anywhere;
	}

	.search a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}
</style>
