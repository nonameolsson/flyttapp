<script lang="ts">
	import { enhance } from '$app/forms';
	import { adminDate } from '#lib/admin-dates.ts';
	import { AdminForms } from '#lib/admin-forms.svelte.ts';
	import { confirmed } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const forms = new AdminForms();

	const last = $derived(data.admins.length <= 1);
</script>

<svelte:head>
	<title>{m.admin_nav_admins()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_admins()}</h1>
<p class="muted">{m.admin_admins_intro()}</p>

<section class="card" aria-labelledby="admin-admins-list">
	<h2 id="admin-admins-list">{m.admin_admins_list_title()}</h2>
	<ul class="admins">
		{#each data.admins as admin (admin.user_id)}
			<li>
				<div>
					<p>
						<strong>{admin.display_name ?? admin.email}</strong>
						{#if admin.is_self}<span class="badge">{m.admin_admins_you()}</span>{/if}
					</p>
					<p class="muted small">
						{#if admin.display_name}{admin.email} ·
						{/if}{m.admin_admins_since({ date: adminDate(admin.created_at) })}
					</p>
				</div>
				{#if !last}
					<form
						method="POST"
						action="?/remove"
						use:enhance={confirmed(
							() =>
								admin.is_self
									? m.admin_admins_remove_self_confirm()
									: m.admin_admins_remove_confirm({ name: admin.display_name ?? admin.email }),
							forms.submit(admin.user_id)
						)}
						class="inline"
					>
						<input type="hidden" name="id" value={admin.user_id} />
						<button type="submit" class="danger" disabled={forms.pending === admin.user_id}>
							{admin.is_self ? m.admin_admins_remove_self() : m.admin_admins_remove()}
						</button>
					</form>
				{/if}
			</li>
		{:else}
			<li class="muted">{m.error_generic()}</li>
		{/each}
	</ul>
	<p class="muted small">
		{last ? m.admin_admins_last_hint() : m.admin_admins_remove_self_hint()}
	</p>
	{#if form && 'removeError' in form}
		<p class="error" role="alert">{form.removeError}</p>
	{:else if form && 'removed' in form}
		<p class="success" role="status" data-answer>{m.admin_admins_removed()}</p>
	{/if}
</section>

<section class="card" aria-labelledby="admin-admins-add">
	<h2 id="admin-admins-add">{m.admin_admins_add_title()}</h2>
	<p class="muted small">{m.admin_admins_add_hint()}</p>
	<form method="POST" action="?/add" use:enhance={forms.submit('add', { reset: true })}>
		<label>
			{m.login_email_label()}
			<input
				name="email"
				type="email"
				autocomplete="off"
				required
				value={form && 'addError' in form ? form.email : ''}
			/>
		</label>
		<button type="submit" disabled={forms.pending === 'add'}>{m.admin_admins_add_button()}</button>
	</form>
	{#if form && 'addError' in form}
		<p class="error" role="alert">{form.addError}</p>
	{:else if form && 'added' in form && form.added}
		<p class="success" role="status">{m.admin_admins_added({ email: form.added })}</p>
	{/if}
</section>

<style>
	.admins {
		list-style: none;
		margin: 0 0 0.5rem;
		padding: 0;
	}

	.admins li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		padding-block: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	.admins li:first-child {
		border-top: none;
	}

	.admins p {
		margin: 0;
	}
</style>
