<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { copyText } from '#lib/copy.ts';
	import { listingName, sourceText } from './labels.ts';
	import { HOME_LINK_DAYS } from '#lib/shortlist.ts';
	import { shareableAd, shareText } from './share.ts';

	/**
	 * Sends a home on (spec 7.3): the phone's own share menu, or a copy where
	 * there is none. The other member gets the home in Flyttapp; anyone else
	 * gets a page with only this home, which needs no account, or the original ad.
	 */
	type Props = {
		listing: Parameters<typeof shareText>[0] &
			Parameters<typeof shareableAd>[0] & {
				id: string;
				description: string | null;
				created_by: string | null;
			};
		/** The household's own photos and notes on the page for others, if its link shows any. */
		ownShown: { photos: number; notes: number } | null;
		/** The other member of the household, when there is one. */
		otherMember: string | null;
		timeZone: string;
		/** What stands beside the button. */
		children: Snippet;
	};
	let { listing, ownShown, otherMember, timeZone, children }: Props = $props();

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
			? ''
			: ad.source === 'facebook'
				? m.share_facebook_hint()
				: m.share_to_others_hint({ source: sourceText(ad.source) })
	);

	/** A text the household put in itself stays off the page (shared_shortlist()). */
	let textLeftOut = $derived(
		Boolean(listing.description) &&
			(listing.created_by !== null ||
				listing.sources.some(({ source }) => source === 'manual' || source === 'facebook'))
	);

	/** The choices open under the finger: the second half of a double tap picks none. */
	const SAME_TAP_MS = 400;
	let openedAt = 0;

	async function start() {
		turn++;
		copied = uncopied = '';
		open = !open;
		if (!open) return;
		openedAt = performance.now();
		// The other member may have turned the link off since: it is asked for again.
		pageUrl = '';
		pageState = 'idle';
		// Dela often stands at the screen's lower edge, with the choices below it.
		await tick();
		choices?.scrollIntoView({ block: 'nearest' });
	}

	/** Opens the choices, for a link from elsewhere that leads to them. */
	export async function show() {
		if (!open) await start();
		button?.scrollIntoView({ block: 'center' });
		button?.focus({ preventScroll: true });
	}

	/** `target` is where the link leads, for the line that says what was copied. */
	async function send(link: { url: string; target: string }, made = false) {
		if (open && performance.now() - openedAt < SAME_TAP_MS) return;
		copied = uncopied = '';
		// Called straight from the tap, which the share menu requires.
		if (navigator.share) {
			try {
				await navigator.share({
					title: listingName(listing),
					text,
					url: link.url
				});
				close();
				return;
			} catch (cause) {
				// Closed without sending, or a menu already open: nothing went wrong.
				const name = cause instanceof Error ? cause.name : '';
				if (name === 'AbortError' || name === 'InvalidStateError') return;
				// Making the link took longer than the tap counts: the next one sends it.
				if (made && name === 'NotAllowedError') {
					pageState = 'ready';
					return;
				}
			}
		}
		const message = `${text}\n${link.url}`;
		if (await copyText(message)) {
			copied = m.share_copied({ text, target: link.target });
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

	const sendToMember = () => {
		turn++;
		return send({
			url: new URL(resolve('/(app)/listings/[id]', { id: listing.id }), location.origin).href,
			target: m.app_name()
		});
	};
	const sendAd = () => {
		turn++;
		return ad && send({ url: ad.url, target: sourceText(ad.source) });
	};

	/** The link to the home's own page, once it is made. */
	let pageUrl = '';
	/** Goes up when something else is done: a link made meanwhile is then kept, not sent. */
	let turn = 0;
	let pageState = $state<'idle' | 'making' | 'ready' | 'failed'>('idle');

	/** The page is made at the first tap: a home nobody shares has none. */
	async function sendPage() {
		if (pageState === 'making' || performance.now() - openedAt < SAME_TAP_MS) return;
		const mine = ++turn;
		const made = !pageUrl;
		if (made) {
			copied = uncopied = '';
			pageState = 'making';
			try {
				const response = await fetch(resolve('/(app)/listings/[id]/share', { id: listing.id }), {
					method: 'POST'
				});
				if (!response.ok) throw new Error(String(response.status));
				pageUrl = ((await response.json()) as { url: string }).url;
			} catch {
				pageState = open && mine === turn ? 'failed' : 'idle';
				return;
			}
		}
		pageState = 'idle';
		if (!open || mine !== turn) return;
		await send({ url: pageUrl, target: m.share_page_target() }, made);
	}
</script>

<svelte:document onkeydown={closeOnEscape} />

<div class="share-row">
	{@render children()}
	<button
		type="button"
		class="link share-button"
		bind:this={button}
		aria-expanded={open}
		aria-controls="{id}-choices"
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
<div id="{id}-choices" class="share-choices" bind:this={choices} hidden={!open}>
	<p>
		<span class="muted small">{m.share_sends()}</span>
		<strong>{text}</strong>
	</p>
	<ul>
		{#if otherMember}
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
		{/if}
		<li>
			<button
				type="button"
				class="secondary"
				aria-describedby="{id}-page{ownShown ? ` ${id}-own` : ''}"
				aria-disabled={pageState === 'making'}
				onclick={sendPage}
			>
				{pageState === 'making'
					? m.share_page_making()
					: copies
						? m.share_copy_others()
						: m.share_to_others()}
			</button>
			<!-- Always there, so a screen reader hears what is put in it. -->
			<span role="status" class="small" class:error={pageState === 'failed'}>
				{pageState === 'ready'
					? m.share_page_again()
					: pageState === 'failed'
						? m.share_page_failed()
						: ''}
			</span>
			<span id="{id}-page" class="muted small">
				{m.share_page_hint({ days: HOME_LINK_DAYS })}
				{textLeftOut ? m.share_page_no_text() : ''}
			</span>
			<!-- Said before it is sent: the last one it was meant for may be someone else. -->
			{#if ownShown}<span id="{id}-own" class="small">{m.share_page_own(ownShown)}</span>{/if}
			<!-- A form, as a page opened after waiting for the link would be stopped as a pop-up. -->
			<form
				method="POST"
				action={resolve('/(app)/listings/[id]/share', { id: listing.id })}
				target="_blank"
			>
				<button type="submit" name="see" value="1" class="link small">{m.share_page_see()}</button>
			</form>
			<a
				class="small share-manage"
				href={resolve('/(app)/listings/[id]/share/choices', { id: listing.id })}
			>
				{m.share_page_manage()}
			</a>
		</li>
		{#if ad}
			<li>
				<button type="button" class="secondary" aria-describedby="{id}-ad" onclick={sendAd}>
					{copies ? m.share_copy_ad() : m.share_to_ad()}
				</button>
				<span id="{id}-ad" class="muted small">{adHint}</span>
			</li>
		{/if}
	</ul>
	<p class="muted small">{m.share_private_hint()}</p>
</div>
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

	.share-choices li > button {
		width: 100%;
		min-width: 0;
		min-height: 2.75rem;
		overflow-wrap: anywhere;
	}

	.share-choices li span:empty {
		display: none;
	}

	.share-choices form {
		margin: 0;
	}

	.share-choices form button {
		min-height: 2.75rem;
	}

	.share-manage {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		min-height: 2.75rem;
	}

	.share-outcome {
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
