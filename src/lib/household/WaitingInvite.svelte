<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { copyText } from '#lib/copy.ts';
	import { kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { INVITE_OUTCOME } from '#lib/household.ts';

	/**
	 * What can be done about someone who is invited and has not signed in yet
	 * (spec 7.1): the email again, the link sent by the member themselves, or
	 * the invitation withdrawn. In their seat under Settings > Household and on
	 * the setup wizard's invitation step, whose `resend` and `withdraw` actions
	 * it posts to.
	 */
	type Props = {
		member: { id: string; email: string };
		/** False when no email has gone out since they were invited. */
		emailed: boolean;
		/** Why the last email was not sent. */
		problem?: string | null;
		/** What the last email came to, when it was sent just now. */
		sent?: string | null;
		/** What the page's address must keep, before the action's name. */
		query?: string;
	};
	let { member, emailed, problem = null, sent = null, query = '' }: Props = $props();

	let pending = $state<'resend' | 'withdraw' | null>(null);
	const warning = $derived(problem ?? (emailed ? null : m.household_email_not_sent()));

	/** The pressed button is disabled meanwhile or gone after: go on from what came of it. */
	function submitting(key: 'resend' | 'withdraw'): SubmitFunction {
		return async (input) => {
			pending = key;
			copied = false;
			const done = await kept({ lost: m.invite_unanswered })(input);
			return async (answer) => {
				await done?.(answer);
				pending = null;
				if (answer.result.type !== 'error') {
					await refocus(() => document.getElementById(INVITE_OUTCOME));
				}
			};
		};
	}

	let copied = $state(false);
	/** What could not be copied, shown to be copied by hand. */
	let uncopied = $state('');
	let field = $state<HTMLTextAreaElement>();
	/** Without a share menu the button copies, and says so. */
	let copies = $state(false);
	onMount(() => (copies = !navigator.share));

	async function share() {
		copied = false;
		uncopied = '';
		const text = m.invite_share_text({ email: member.email });
		const url = new URL(`${resolve('/login')}?invited`, location.origin).href;
		// Called straight from the tap, which the share menu requires.
		if (navigator.share) {
			try {
				await navigator.share({ text, url });
				return;
			} catch (cause) {
				// Closed without sending, or a menu already open: nothing went wrong.
				const name = cause instanceof Error ? cause.name : '';
				if (name === 'AbortError' || name === 'InvalidStateError') return;
			}
		}
		if (await copyText(`${text}\n${url}`)) {
			copied = true;
			return;
		}
		uncopied = `${text}\n${url}`;
		await tick();
		field?.focus();
		field?.select();
	}
</script>

{#if warning}
	<p class="warning" id={INVITE_OUTCOME} role={problem ? 'alert' : undefined} tabindex="-1">
		{warning}
	</p>
{:else if sent}
	<p class="success" id={INVITE_OUTCOME} role="status" tabindex="-1">{sent}</p>
{:else}
	<p class="seat-note">{m.household_waiting_note()}</p>
{/if}

<div class="actions">
	<form method="POST" action="?{query}/resend" use:enhance={submitting('resend')}>
		<input type="hidden" name="id" value={member.id} />
		<button
			type="submit"
			class="link seat-action"
			aria-label={m.household_resend_to({ email: member.email })}
			disabled={pending !== null}
		>
			{pending === 'resend' ? m.household_sending() : m.household_resend()}
		</button>
	</form>
	<button
		type="button"
		class="link seat-action"
		aria-label={(copies ? m.invite_copy_to : m.invite_share_to)({ email: member.email })}
		onclick={share}
	>
		{copies ? m.invite_copy() : m.invite_share()}
	</button>
	<form method="POST" action="?{query}/withdraw" use:enhance={submitting('withdraw')}>
		<input type="hidden" name="id" value={member.id} />
		<button
			type="submit"
			class="link seat-action"
			aria-label={m.household_cancel_invitation_to({ email: member.email })}
			disabled={pending !== null}
		>
			{pending === 'withdraw' ? m.household_cancelling() : m.household_cancel_invitation()}
		</button>
	</form>
</div>
<!-- Always there, so a screen reader hears what is put in it. -->
<p class="copied success small" role="status">
	{copied ? m.invite_copied({ email: member.email }) : ''}
</p>
{#if uncopied}
	<label>
		<span class="error small">{m.share_copy_failed()}</span>
		<textarea readonly rows="4" bind:this={field} value={uncopied}></textarea>
	</label>
{/if}

<style>
	.warning,
	.success {
		margin: 0.5rem 0 0;
	}

	.copied {
		margin: 0;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
		margin-top: 0.35rem;
	}

	.actions form {
		display: block;
		margin: 0;
	}
</style>
