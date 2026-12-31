<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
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
		timeZone: string;
		/** What stands beside the button. */
		children: Snippet;
	};
	let { listing, otherMember, timeZone, children }: Props = $props();

	const id = $props.id();
	let open = $state(false);
	/** What was copied, said beside the button. */
	let copied = $state('');
	/** What could not be copied, shown to be copied by hand. */
	let uncopied = $state('');
	let button = $state<HTMLButtonElement>();
	let choices = $state<HTMLDivElement>();
	let field = $state<HTMLTextAreaElement>();
	/** Without a share menu the buttons copy, and say so. */
	let copies = $state(false);
	onMount(() => (copies = !navigator.share));

	let text = $derived(shareText(listing, timeZone));
	let ad = $derived(shareableAd(listing));
	let adHint = $derived(
		!ad
			? m.share_no_ad_hint()
			: ad.source === 'facebook'
				? m.share_facebook_hint()
				: m.share_to_others_hint({ source: sourceText(ad.source) })
	);

	/** The choices open under the finger: the second half of a double tap picks none. */
	const SAME_TAP_MS = 400;
	let openedAt = 0;

	async function start() {
		copied = uncopied = '';
		// Alone in the household there is nothing to choose between.
		if (!otherMember) return sendToOthers();
		open = !open;
		if (!open) return;
		openedAt = performance.now();
		// Dela often stands at the screen's lower edge, with the choices below it.
		await tick();
		choices?.scrollIntoView({ block: 'nearest' });
	}

	/** `target` is where the link leads, for the line that says what was copied. */
	async function send(link: { url: string; target: string } | null) {
		if (open && performance.now() - openedAt < SAME_TAP_MS) return;
		copied = uncopied = '';
		// Called straight from the tap, which the share menu requires.
		if (navigator.share) {
			try {
				await navigator.share({
					title: listingName(listing),
					text,
					...(link ? { url: link.url } : {})
				});
				close();
				return;
			} catch (cause) {
				// Closed without sending, or a menu already open: nothing went wrong.
				const name = cause instanceof Error ? cause.name : '';
				if (name === 'AbortError' || name === 'InvalidStateError') return;
			}
		}
		const message = link ? `${text}\n${link.url}` : text;
		if (await copyText(message)) {
			copied = link ? m.share_copied({ text, target: link.target }) : m.share_copied_text({ text });
			close();
			return;
		}
		// The text to copy by hand takes the choices' place.
		uncopied = message;
		open = false;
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

	function closeOnEscape(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !open) return;
		const at = document.activeElement;
		if (at === button || choices?.contains(at)) close();
	}

	const sendToMember = () =>
		send({
			url: new URL(resolve('/(app)/listings/[id]', { id: listing.id }), location.origin).href,
			target: m.app_name()
		});
	const sendToOthers = () => send(ad && { url: ad.url, target: sourceText(ad.source) });
</script>

<svelte:document onkeydown={closeOnEscape} />

<div class="share-row">
	{@render children()}
	<button
		type="button"
		class="link share-button"
		bind:this={button}
		aria-expanded={otherMember ? open : undefined}
		aria-controls={otherMember ? `${id}-choices` : undefined}
		aria-describedby={otherMember ? undefined : `${id}-others`}
		onclick={start}
	>
		<svg viewBox="0 0 14 16" aria-hidden="true">
			<path d="M7 10V1.5M3.8 4.5 7 1.3l3.2 3.2M4 7H1.5v7.5h11V7H10" />
		</svg>
		{m.share_button()}
	</button>
</div>
<!-- Always there, so a screen reader hears what is put in it. -->
<p class="share-outcome success small" role="status">{copied}</p>
{#if otherMember}
	<div id="{id}-choices" class="share-choices" bind:this={choices} hidden={!open}>
		<p>
			<span class="muted small">{m.share_sends()}</span>
			<strong>{text}</strong>
		</p>
		<ul>
			<li>
				<button
					type="button"
					class="secondary"
					aria-describedby="{id}-member"
					onclick={sendToMember}
				>
					{copies
						? m.share_copy_member({ name: otherMember })
						: m.share_to_member({ name: otherMember })}
				</button>
				<span id="{id}-member" class="muted small">{m.share_to_member_hint()}</span>
			</li>
			<li>
				<button
					type="button"
					class="secondary"
					aria-describedby="{id}-others"
					onclick={sendToOthers}
				>
					{#if copies}
						{ad ? m.share_copy_others() : m.share_copy_text()}
					{:else}
						{ad ? m.share_to_others() : m.share_text_to_others()}
					{/if}
				</button>
				<span id="{id}-others" class="muted small">{adHint}</span>
			</li>
		</ul>
		<p class="muted small">{m.share_private_hint()}</p>
	</div>
{:else}
	<!-- Alone, one tap shares: what goes along is said before it. -->
	<p id="{id}-others" class="share-alone muted small">{adHint}</p>
{/if}
{#if uncopied}
	<label class="share-failed">
		<span class="error small">{m.share_copy_failed()}</span>
		<textarea readonly rows="4" bind:this={field} value={uncopied}></textarea>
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
		/* The links' tap areas reach past them: stacked, they must not overlap. */
		row-gap: 0.95rem;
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

	/* It unfolds, unlike a share button that opens the phone's menu at once. */
	.share-button[aria-expanded]::after {
		content: '';
		width: 0.5rem;
		height: 0.5rem;
		background: var(--chevron) no-repeat center / contain;
	}

	.share-button[aria-expanded='true']::after {
		transform: rotate(180deg);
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

	.share-choices strong {
		font-weight: 500;
	}

	.share-choices ul {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		gap: 0.75rem 1rem;
		margin: 0.6rem 0;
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
		width: 100%;
		min-width: 0;
		min-height: 2.75rem;
		overflow-wrap: anywhere;
	}

	.share-outcome,
	.share-alone {
		flex: 1 1 100%;
		margin: 0;
	}

	.share-failed textarea {
		field-sizing: content;
	}

	.share-failed {
		flex: 1 1 100%;
		margin: 0.35rem 0 0;
	}
</style>
