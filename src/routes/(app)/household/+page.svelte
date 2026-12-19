<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const formatDate = (iso: string) =>
		new Date(iso).toLocaleDateString(getLocale() === 'sv' ? 'sv-SE' : 'en-GB');
</script>

<svelte:head>
	<title>{m.household_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.household_title()}</h1>

<section class="card">
	<form method="POST" action="?/rename" use:enhance class="inline">
		<label>
			{m.household_name_label()}
			<input name="name" value={data.household.name} maxlength="100" required />
		</label>
		<button type="submit">{m.household_rename()}</button>
	</form>
	{#if form?.renamed}<p role="status">{m.household_renamed()}</p>{/if}
	{#if form?.renameError}<p class="error" role="alert">{form.renameError}</p>{/if}
</section>

<section class="card">
	<h2>{m.household_members()}</h2>
	<ul>
		{#each data.members as member (member.id)}
			<li>
				{member.display_name ?? member.email}
				{#if member.display_name}<span class="muted">({member.email})</span>{/if}
				{#if member.id === data.profile.id}<span class="muted">· {m.household_you()}</span>{/if}
			</li>
		{/each}
	</ul>

	{#if data.invitations.length > 0}
		<h3>{m.household_invitations()}</h3>
		<ul>
			{#each data.invitations as invitation (invitation.id)}
				<li>
					{invitation.email}
					<span class="muted">
						· {m.household_invited_on({ date: formatDate(invitation.created_at) })}
					</span>
					<form method="POST" action="?/cancel" use:enhance class="inline">
						<input type="hidden" name="id" value={invitation.id} />
						<button type="submit" class="link">{m.household_cancel_invitation()}</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
	{#if form && 'cancelError' in form}<p class="error" role="alert">{form.cancelError}</p>{/if}
</section>

<section class="card">
	<h2>{m.household_invite_title()}</h2>
	{#if data.canInvite}
		<p>{m.household_invite_intro()}</p>
		<form method="POST" action="?/invite" use:enhance>
			<label>
				{m.household_invite_email_label()}
				<input type="email" name="email" value={form?.email ?? ''} autocomplete="off" required />
			</label>
			{#if form?.inviteError}<p class="error" role="alert">{form.inviteError}</p>{/if}
			<button type="submit">{m.household_invite_send()}</button>
		</form>
	{:else}
		<p class="muted">{m.household_full()}</p>
	{/if}
	{#if form?.inviteSuccess}<p role="status">{form.inviteSuccess}</p>{/if}
</section>
