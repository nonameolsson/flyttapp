<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { copyText } from '#lib/copy.ts';
	import { listingName, sourceText } from './labels.ts';
	import { shareableAd, shareText } from './share.ts';

	/**
	 * Sends a home on (spec 7.3): the phone's own share menu, or a copy where
	 * there is none. The other member gets the home in Flyttapp; anyone else
	 * gets the original ad, as they cannot sign in.
	 */
	type Props = {
		listing: Parameters<typeof shareText>[0] & Parameters<typeof shareableAd>[0] & { id: string };
		/** The other member of the household, when there is one. */
		otherMember: string | null;
		/** What stands beside the button. */
		children: Snippet;
	};
	let { listing, otherMember, children }: Props = $props();

	const id = $props.id();
	let open = $state(false);
	let outcome = $state<'copied' | 'failed' | null>(null);
	/** What could not be copied, shown to be copied by hand. */
	let uncopied = $state('');
	let button = $state<HTMLButtonElement>();
	let choices = $state<HTMLDivElement>();
	let field = $state<HTMLTextAreaElement>();

	let text = $derived(shareText(listing));
	let ad = $derived(shareableAd(listing));

	async function start() {
		outcome = null;
		// Alone in the household there is nothing to choose between.
		if (!otherMember) return send(ad?.url);
		open = !open;
		if (!open) return;
		// Dela often stands at the screen's lower edge, with the choices below it.
		await tick();
		choices?.scrollIntoView({ block: 'nearest' });
	}

	async function send(url: string | undefined) {
		outcome = null;
		// Called straight from the tap, which the share menu requires.
		if (navigator.share) {
			try {
				await navigator.share({ title: listingName(listing), text, ...(url ? { url } : {}) });
				close();
				return;
			} catch (cause) {
				// Closed without sending, or a menu already open: nothing went wrong.
				const name = cause instanceof Error ? cause.name : '';
				if (name === 'AbortError' || name === 'InvalidStateError') return;
			}
		}
		const message = url ? `${text}\n${url}` : text;
		if (await copyText(message)) {
			outcome = 'copied';
			close();
			return;
		}
		uncopied = message;
		outcome = 'failed';
		await tick();
		field?.focus();
		field?.select();
	}

	function close() {
		if (!open) return;
		open = false;
		// The choice that had the focus is gone.
		button?.focus({ preventScroll: true });
	}

	const sendToMember = () =>
		send(new URL(resolve('/(app)/listings/[id]', { id: listing.id }), location.origin).href);
</script>

<div class="share-row">
	{@render children()}
	<button
		type="button"
		class="link share-button"
		bind:this={button}
		aria-expanded={otherMember ? open : undefined}
		aria-controls={otherMember ? `${id}-choices` : undefined}
		onclick={start}
	>
		<svg viewBox="0 0 14 16" aria-hidden="true">
			<path d="M7 10V1.5M3.8 4.5 7 1.3l3.2 3.2M4 7H1.5v7.5h11V7H10" />
		</svg>
		{m.share_button()}
	</button>
</div>
{#if otherMember}
	<div id="{id}-choices" class="share-choices" bind:this={choices} hidden={!open}>
		<p class="share-text">{text}</p>
		<ul>
			<li>
				<button
					type="button"
					class="secondary"
					aria-describedby="{id}-member"
					onclick={sendToMember}
				>
					{m.share_to_member({ name: otherMember })}
				</button>
				<span id="{id}-member" class="muted small">{m.share_to_member_hint()}</span>
			</li>
			<li>
				<button
					type="button"
					class="secondary"
					aria-describedby="{id}-others"
					onclick={() => send(ad?.url)}
				>
					{m.share_to_others()}
				</button>
				<span id="{id}-others" class="muted small">
					{ad ? m.share_to_others_hint({ source: sourceText(ad.source) }) : m.share_no_ad_hint()}
				</span>
			</li>
		</ul>
		<p class="muted small">{m.share_private_hint()}</p>
	</div>
{/if}
<!-- Always there, so a screen reader hears what is put in it. -->
<p class="share-outcome small" role="status">
	{#if outcome === 'copied'}{m.share_copied()}{/if}
</p>
{#if outcome === 'failed'}
	<label class="share-failed">
		<span class="small">{m.share_copy_failed()}</span>
		<textarea readonly rows="3" bind:this={field} value={uncopied}></textarea>
	</label>
{/if}

<style>
	.share-row {
		display: flex;
		flex: 1 1 100%;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0 1rem;
		min-width: 0;
		margin-top: 0.35rem;
	}

	/* Enlarged text: the button moves below the links instead of squeezing them. */
	.share-row > :global(ul) {
		flex: 1 1 9rem;
		min-width: 0;
	}

	/* A tab cap like the tag's other actions, at the end of the ad's own row. */
	.share-button {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 0.4rem;
		min-width: 2.75rem;
		min-height: 2.75rem;
		margin-left: auto;
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.9rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-decoration: none;
	}

	@media (hover: hover) {
		.share-button:hover {
			text-decoration: underline;
		}
	}

	.share-button svg {
		width: 0.85rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.share-choices {
		flex: 1 1 100%;
		min-width: 0;
		margin-top: 0.35rem;
		padding-top: 0.6rem;
		border-top: 1px dashed var(--color-keyline);
		/* Clear of the screen's edge, and of what is pinned there. */
		scroll-margin-bottom: calc(var(--dock, 0px) + 0.75rem);
	}

	.share-choices[hidden] {
		display: none;
	}

	.share-choices p {
		margin: 0;
	}

	.share-text {
		font-weight: 500;
	}

	.share-choices ul {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		gap: 0.75rem 1rem;
		margin: 0.6rem 0 0.75rem;
		padding: 0;
		list-style: none;
	}

	.share-choices li {
		display: grid;
		align-content: start;
		gap: 0.25rem;
		margin: 0;
	}

	.share-choices li button {
		min-width: 0;
		min-height: 2.75rem;
		overflow-wrap: anywhere;
	}

	.share-outcome {
		flex: 1 1 100%;
		margin: 0;
	}

	.share-failed {
		flex: 1 1 100%;
		margin: 0.35rem 0 0;
	}
</style>
