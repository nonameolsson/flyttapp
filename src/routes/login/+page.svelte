<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { forgetChangelogSeen } from '#lib/changelog/seen.svelte.ts';
	import { dropKeptImpressions } from '#lib/listings/impression.ts';
	import { dropDrafts } from '#lib/listings/new-draft.ts';
	import { dropKeptAsks } from '#lib/listings/queue-apply.ts';
	import { dropKeptReplies } from '#lib/listings/reply.ts';
	import { dropKeptMessages } from '#lib/messages.ts';
	import { forgetNearMe } from '#lib/map/near-me.svelte.ts';
	import { forgetLastPlace } from '#lib/nav/last-place.ts';
	import { forgetOpened } from '#lib/nav/opened-from.ts';
	import { forgetTabPlaces } from '#lib/nav/tab-places.ts';
	import { forgetBase } from '#lib/nav/tab-stack.ts';
	import { showAppBadge } from '#lib/notifications/app-badge.ts';
	import { dropKeptInspections } from '#lib/inspection.ts';
	import { dropKeptBoxes } from '#lib/moving-boxes.ts';
	import { dropAddressMessages } from '#lib/address-message.ts';
	import { dropKeptDays } from '#lib/day-screen.ts';
	import { dropInviteMessages } from '#lib/invite-messages.ts';
	import { dropRecapDrafts } from '#lib/kept-recap.ts';
	import { dropKeptLists } from '#lib/move-lists.ts';
	import { dropKeptViewings } from '#lib/viewing.ts';
	import { todayIn } from '#lib/queues.ts';
	import { dropQueueVisits } from '#lib/queue-visits.ts';
	import { dropKeptPhotos } from '#lib/viewing/kept-photos.ts';
	import { dropKeptLayouts } from '#lib/kept-layout.ts';
	import { dropKeptOpenings } from '#lib/kept-openings.ts';
	import { dropPhotoMarks } from '#lib/photo-marks.ts';
	import { dropTemplateDrafts } from '#lib/template-draft.ts';
	import { SENTENCE_KEY } from '#lib/kept-sentence.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let sent = $derived(form?.sent === true);
	let email = $derived(form?.email ?? '');
	let error = $derived(form?.error ?? (data.linkError ? m.login_error_link() : null));

	const linkFirst = $derived(data.linkError || data.invited);

	// The door opens when a link is sent, and on the way in after a password.
	let entering = $state(false);
	let open = $derived(sent || entering);

	// Signing out lands here: texts kept on this device go with it.
	onMount(() => {
		forgetOpened();
		forgetTabPlaces();
		forgetBase();
		forgetLastPlace();
		forgetNearMe();
		// So does the number on the app's icon.
		void showAppBadge(0);
		try {
			dropKeptReplies(localStorage, 'all');
			dropKeptImpressions(localStorage, 'all');
			dropKeptMessages(localStorage, 'all');
			dropKeptAsks(localStorage);
			dropQueueVisits(localStorage);
			// Notes from a viewing not saved yet stay when the session only ran
			// out: they are sent once the member has signed in again.
			const left = ['signed_out', 'account_deleted'].some((name) =>
				new URLSearchParams(location.search).has(name)
			);
			if (left) forgetChangelogSeen();
			if (left) dropKeptLayouts(sessionStorage);
			if (left) dropKeptOpenings(sessionStorage);
			if (left) sessionStorage.removeItem(SENTENCE_KEY);
			// The same goes for a listing or a message template being added.
			dropTemplateDrafts(localStorage, left ? 'all' : 'old');
			dropPhotoMarks(localStorage, left ? 'all' : 'old');
			dropDrafts(localStorage, left ? 'all' : 'old');
			dropKeptViewings(localStorage, left ? 'all' : 'old');
			dropKeptInspections(localStorage, left ? 'all' : 'old');
			dropKeptBoxes(localStorage, left ? 'all' : 'old');
			dropKeptDays(localStorage, left ? 'all' : 'signin', todayIn('Europe/Stockholm'));
			dropKeptLists(localStorage, left ? 'all' : 'old');
			dropAddressMessages(localStorage, left ? 'all' : 'old');
			dropInviteMessages(localStorage, left ? 'all' : 'old');
			dropRecapDrafts(localStorage, left ? 'all' : 'old');
			void dropKeptPhotos(left ? 'all' : 'old').catch(() => {});
		} catch {
			// Storage off: nothing was kept.
		}
	});

	const DOOR_MS = 800;
	const signIn: SubmitFunction =
		() =>
		async ({ result, update }) => {
			if (result.type === 'redirect' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
				entering = true;
				await new Promise((done) => setTimeout(done, DOOR_MS));
			}
			await update();
		};
</script>

<svelte:head>
	<title>{m.login_title()} · {m.app_name()}</title>
</svelte:head>

<main class="narrow door" class:open>
	{#if open}<div class="door-leaf" aria-hidden="true"></div>{/if}
	<h1>{m.app_name()}</h1>

	{#if data.accountDeleted && !sent}
		<p role="status" class="success">{m.login_account_deleted()}</p>
	{/if}
	{#if data.label && !sent}
		<p class="helper">{m.login_helper()}</p>
	{/if}
	{#if !sent}
		<h2>{m.login_title()}</h2>
		{#if linkFirst}
			<!-- An old link, or an invited person's first visit: they need a link, not a password. -->
			{#if data.invited}<p>{m.login_invited_intro()}</p>{/if}
			<form method="POST" action="?{data.invited ? 'invited' : 'error=link'}&/send" use:enhance>
				{#if error}<p class="error" role="alert">{error}</p>{/if}
				<label>
					{m.login_email_label()}
					<input type="email" name="email" defaultValue={email} autocomplete="username" required />
				</label>
				<button type="submit">
					{data.invited ? m.login_send_link() : m.login_send_new_link()}
				</button>
			</form>
			<p><a href={resolve('/login')}>{m.login_password_instead()}</a></p>
		{:else}
			<p>{m.login_intro()}</p>
			<form method="POST" action="?/password" use:enhance={signIn}>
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
				<button type="submit" formaction="?/send" class="link">
					{m.login_send_link_instead()}
				</button>
				<button type="submit" formaction="?/forgot" class="link">
					{m.login_forgot_password()}
				</button>
			</form>
		{/if}
		<p>{m.login_no_account()} <a href={resolve('/signup')}>{m.signup_title()}</a></p>
	{:else}
		<p role="status">
			{form && 'forgot' in form ? m.login_forgot_sent({ email }) : m.login_link_sent({ email })}
		</p>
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

<style>
	.helper {
		padding: 0.75rem;
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}
</style>
