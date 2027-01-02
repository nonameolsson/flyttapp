<script lang="ts">
	// Messages to the friends, ready to change and send (spec 7.19, issue #420). The app
	// sends nothing itself, and a changed text is kept on this device only.
	import { onMount, untrack } from 'svelte';
	import { copyText } from '#lib/copy.ts';
	import {
		addressBlock,
		firstMessage,
		keepMessage,
		makeMessage,
		messageKey,
		offeredMessages,
		parseMessage,
		partsOf,
		saysAddress,
		withAddresses,
		withNewLink,
		withoutAddresses,
		withPlan,
		type ChangedPart,
		type MessageKind,
		type OpenJob,
		type WrittenMessage
	} from '#lib/invite-messages.ts';
	import { looksLikeCode, type InvitePart } from '#lib/invite.ts';
	import { weatherOf } from '#lib/forecast.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type {
		InviteSettings,
		Language,
		MovePartFields,
		MovePartPlace
	} from '#lib/supabase/database.types.ts';

	type Part = MovePartFields &
		MovePartPlace &
		Pick<InvitePart, 'from' | 'to' | 'forecast'> & { id: string };

	let {
		parts,
		changed,
		cancelled,
		jobs,
		missing,
		settings,
		today,
		moved,
		recap,
		takesPhotos,
		links,
		onlanguage,
		asked,
		language: first,
		userId,
		listingId
	}: {
		parts: readonly Part[];
		changed: readonly ChangedPart[];
		/** Taken away just now, though friends had said yes to them. */
		cancelled: readonly Part[];
		/** Those that still take somebody. */
		jobs: readonly OpenJob[];
		/** What nobody brings yet, in the message's language. */
		missing: (locale: Language) => string[];
		settings: InviteSettings;
		today: string;
		/** The last day of the move has passed: what is left is to say thank you. */
		moved: boolean;
		/** The page with the photos, while its link works. */
		recap: { url: string; until: string; language: Language } | null;
		/** Friends can still send photos through a link. */
		takesPhotos: boolean;
		/** Those that work, the newest first. */
		links: readonly { url: string; language: Language }[];
		/** A link whose page is in this language is wanted. */
		onlanguage: (language: Language) => void;
		/** Which message a notice asked for. */
		asked: string | null;
		language: Language;
		userId: string;
		listingId: string;
	} = $props();

	const NAMES: Record<MessageKind, () => string> = {
		cancelled: m.invite_message_kind_cancelled,
		invite: m.invite_message_kind_invite,
		change: m.invite_message_kind_change,
		jobs: () => (missing('sv').length > 0 ? m.bring_message_kind() : m.invite_jobs_title()),
		addresses: m.invite_message_kind_addresses,
		weather: m.weather_title,
		reminder: m.invite_message_kind_reminder,
		thanks: m.invite_message_kind_thanks
	};

	const about = $derived({
		parts,
		changed,
		cancelled,
		jobs,
		missing,
		settings,
		today,
		moved,
		recap,
		takesPhotos
	});
	const offered = $derived(offeredMessages(about));
	let picked = $state<MessageKind | null>(null);
	const kind = $derived(
		picked && offered.includes(picked) ? picked : firstMessage(offered, asked, about)
	);
	/** In the language of a link there is, which the page behind it has. */
	let language = $state<Language>(
		untrack(() =>
			moved && recap
				? recap.language
				: links.length === 0 || links.some((link) => link.language === first)
					? first
					: links[0].language
		)
	);
	/** Opens one of them, for a button elsewhere on the page. */
	export function open(what: MessageKind) {
		picked = what;
		const title = document.getElementById('messages-title');
		title?.focus({ preventScroll: true });
		title?.scrollIntoView({ block: 'start' });
	}
	const other = $derived<Language>(language === 'sv' ? 'en' : 'sv');
	/** None once the move is over and the links have ended, when a thank-you needs none. */
	const url = $derived((links.find((one) => one.language === language) ?? links[0])?.url ?? '');
	const pageIn = $derived(
		(kind === 'thanks' ? recap : links.find((one) => one.url === url))?.language ?? language
	);
	const made = $derived(makeMessage(kind, { ...about, url }, language));
	/** A notice told of bad weather that is not in the forecast any more. */
	const cleared = $derived(
		asked === 'weather' &&
			picked === null &&
			!offered.includes('weather') &&
			parts.some((part) => part.day >= today && weatherOf(part))
	);
	const block = $derived(addressBlock(partsOf(kind, about), language));

	const key = $derived(messageKey(userId, listingId, kind, language));
	/** What the member has written, by where it is kept. */
	let written = $state<Record<string, WrittenMessage | null>>({});
	let ready = $state(false);
	onMount(() => {
		ready = true;
		canShare = 'share' in navigator;
	});
	const own = $derived.by(() => {
		if (key in written) return written[key];
		if (!ready) return null;
		try {
			return parseMessage(localStorage.getItem(key), Date.now());
		} catch {
			return null;
		}
	});
	const changedText = $derived(own && withPlan(own, made, block));
	const text = $derived(changedText?.text ?? made);
	const withStreet = $derived(block !== '' && text.includes(block));
	/** Something that friends need is missing from the text, or wrong there. */
	const empty = $derived(text.trim() === '');
	const noLink = $derived(!empty && kind !== 'thanks' && !text.includes(url));
	/** Written by hand, or left when the tick was taken away. */
	const streetLeft = $derived(!withStreet && saysAddress(text, parts));

	function keep(next: WrittenMessage | null) {
		copied = null;
		written[key] = next && next.text !== next.made ? next : null;
		try {
			const kept = next && keepMessage(next, Date.now());
			if (kept) localStorage.setItem(key, kept);
			else localStorage.removeItem(key);
		} catch {
			// Without storage the text lasts as long as the page.
		}
	}
	/** A change to an old text leaves it old, until the member says that it is checked. */
	const write = (next: string) =>
		keep({
			text: next,
			made: changedText?.old && own ? own.made : made,
			block: block && next.includes(block) ? block : changedText?.old && own ? own.block : ''
		});
	/** The thank-you has another link than the one that works now, or none. */
	const oldRecap = $derived(kind === 'thanks' && recap !== null && !text.includes(recap.url));
	const checked = () => keep({ text, made, block: withStreet ? block : '' });

	let canShare = $state(false);
	let copied = $state<boolean | null>(null);
	let field = $state<HTMLTextAreaElement>();

	async function copy() {
		copied = await copyText(text);
		if (copied) setTimeout(() => (copied &&= null), 2500);
		else field?.select();
	}
	async function send() {
		try {
			await navigator.share({ text });
		} catch (cause) {
			// Closed without sending, or a menu already open: nothing went wrong.
			const why = cause instanceof Error ? cause.name : '';
			if (why !== 'AbortError' && why !== 'InvalidStateError') await copy();
		}
	}
</script>

<div class="messages">
	<div class="head">
		<h3 id="messages-title" tabindex="-1">{m.invite_messages_title()}</h3>
		<button
			type="button"
			class="link"
			lang={other}
			onclick={() => ((language = other), (copied = null))}
		>
			{other === 'en' ? 'In English' : 'På svenska'}
		</button>
	</div>
	{#if cleared}<p role="status">{m.weather_gone()}</p>{/if}
	{#if offered.length > 1}
		<div class="chips" role="group" aria-labelledby="messages-title">
			{#each offered as one (one)}
				<button
					type="button"
					class="chip"
					aria-pressed={kind === one}
					onclick={() => ((picked = one), (copied = null))}
				>
					{NAMES[one]()}
				</button>
			{/each}
		</div>
	{/if}
	<div class="field">
		<!-- The heading and the chosen button say it already. -->
		<label class="visually-hidden" for="invite-message">{NAMES[kind]()}</label>
		<textarea
			id="invite-message"
			rows={Math.min(14, text.split('\n').length + 3)}
			lang={language}
			aria-describedby="invite-message-hint"
			bind:this={field}
			bind:value={() => text, write}></textarea>
		<p class="muted small" id="invite-message-hint">{m.invite_messages_hint()}</p>
	</div>
	{#if pageIn !== language}
		<div class="again">
			<p>
				<strong>
					{language === 'en' ? m.invite_message_page_sv() : m.invite_message_page_en()}
				</strong>
			</p>
			{#if kind !== 'thanks'}
				<button type="button" class="link" onclick={() => onlanguage(language)}>
					{language === 'en' ? m.invite_message_link_en() : m.invite_message_link_sv()}
				</button>
			{/if}
		</div>
	{/if}
	{#if changedText}
		<div class="again">
			{#if changedText.old}
				<p role="status">
					<strong>
						{kind === 'weather'
							? m.weather_message_old()
							: kind === 'thanks'
								? m.recap_message_old()
								: m.invite_message_old()}
					</strong>
				</p>
				{#if oldRecap && own}
					<button
						type="button"
						class="link"
						onclick={() => {
							keep({ text: withNewLink(text, own.made, made), made, block: '' });
							field?.focus();
						}}
					>
						{m.recap_message_add()}
					</button>
				{/if}
				<button
					type="button"
					class="link"
					onclick={() => {
						checked();
						field?.focus();
					}}
				>
					{m.invite_message_checked()}
				</button>
			{/if}
			<button
				type="button"
				class="link"
				onclick={() => {
					keep(null);
					field?.focus();
				}}
			>
				{m.invite_message_again()}
			</button>
		</div>
	{/if}
	{#if block}
		<div class="street">
			<label class="tick">
				<input
					type="checkbox"
					checked={withStreet}
					aria-describedby="invite-message-street"
					onchange={(event) =>
						write(
							event.currentTarget.checked
								? withAddresses(text, block)
								: withoutAddresses(text, block)
						)}
				/>
				{m.invite_message_street()}
			</label>
			<p class="muted small" id="invite-message-street">{m.invite_message_street_hint()}</p>
		</div>
	{/if}
	<p class="look" role="status">
		{#if looksLikeCode([url, recap?.url].reduce<string>((left, one) => (one ? left.replaceAll(one, '') : left), text))}{m.invite_code_warning()}{/if}
		{#if streetLeft}{m.invite_message_street_left()}{/if}
		{#if noLink}{m.invite_message_no_link()}{/if}
	</p>
	{#if copied === false}<p class="error small" role="alert">{m.lists_copy_failed()}</p>{/if}
	<div class="send">
		{#if canShare}
			<button type="button" disabled={empty} onclick={send}>{m.invite_message_send()}</button>
		{/if}
		<button type="button" class:secondary={canShare} disabled={empty} onclick={copy}>
			{copied ? m.lists_message_copied_short() : m.lists_message_copy()}
		</button>
	</div>
	<!-- Said aloud: the button's new label alone is not announced. -->
	<p class="visually-hidden" role="status">{copied ? m.lists_message_copied() : ''}</p>
</div>

<style>
	.messages {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	.messages > :global(*),
	.again > * {
		margin: 0;
	}

	h3:focus {
		outline: none;
	}

	.chips,
	.send {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 1rem;
	}

	.head h3 {
		margin: 0;
	}

	/* The whole message is seen before it is sent. */
	textarea {
		width: 100%;
		field-sizing: content;
	}

	.street p {
		margin: 0;
	}

	.tick {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.tick input {
		flex: none;
		margin: 0;
		width: 1.35rem;
		height: 1.35rem;
	}

	/* Long words break with large text on a narrow phone. */
	.tick,
	.send button {
		min-width: 0;
		max-width: 100%;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.look {
		font-weight: 700;
	}

	.again {
		display: grid;
		justify-items: start;
	}

	.link {
		min-height: 2.75rem;
		text-align: start;
	}
</style>
