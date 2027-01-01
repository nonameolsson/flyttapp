<script lang="ts">
	// What is left on "Redo att söka" before the household applies for this home
	// (spec 7.2, 7.5), with the way to each. Information only: it stops nobody.
	import { resolve } from '$app/paths';
	import { isMonthOld, papersText } from '#lib/finance/papers-text.ts';
	import type { PaperToFix } from '#lib/finance/readiness.ts';
	import { reloadPage } from '#lib/instant/instant.ts';
	import { applicationItemLabel } from '#lib/finance/summary.ts';
	import type { LandlordNote } from '#lib/landlord-notes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Fold from './Fold.svelte';

	type Props = {
		/** Null when the checklist could not be read: said, or its absence would look like all is well. */
		papers: PaperToFix[] | null;
		/** Each member's name by id. A household of one is not named. */
		members: Record<string, string>;
		/** Let by queue time: interest is registered, not applied with a letter. */
		byQueue: boolean;
		note: LandlordNote | null;
		/** Goes to what the landlord asks for, further down the page. */
		onlandlord: (event: MouseEvent) => void;
		open: boolean;
	};

	let { papers, members, byQueue, note, onlandlord, open = $bindable() }: Props = $props();

	const locale = getLocale();

	let fold = $state<{ show: () => Promise<void> }>();
	/** Opens the list and goes there, from elsewhere on the page. */
	export const show = () => fold?.show() ?? Promise.resolve();

	let asking = $state(false);
	/** Asks for the list again; the keyboard follows when the button goes with the answer. */
	async function askAgain() {
		asking = true;
		await reloadPage();
		asking = false;
		if (papers) await show();
	}

	let named = $derived(Object.keys(members).length > 1);

	const nameOf = ({ userId }: PaperToFix) => members[userId] ?? m.member_unknown();

	let answer = $derived.by(() => {
		if (!papers) return m.before_unread();
		if (papers.length === 0) return m.before_ready();
		const groups = [
			[m.before_missing, papers.filter(({ state }) => state === 'missing')],
			[m.before_stale_month, papers.filter(isMonthOld)],
			[m.before_stale, papers.filter((one) => one.state === 'stale' && !isMonthOld(one))]
		] as const;
		return groups
			.filter(([, some]) => some.length > 0)
			.map(([text, some]) => text({ items: papersText(some, members, locale) }))
			.join(' ');
	});

	/**
	 * The field to go to: a reference counts once it is written down, a paper that
	 * is too old gets a new date, and the others are ticked.
	 */
	function placeOf({ item, state, userId }: PaperToFix): string {
		if (item === 'references') return `f-reference_info-${userId}`;
		return `${state === 'stale' ? 'd' : 'check'}-${item}-${userId}`;
	}

	function stateText(paper: PaperToFix): string {
		if (paper.state === 'missing') return m.before_state_missing();
		return isMonthOld(paper) ? m.application_state_stale_month() : m.application_state_stale();
	}
</script>

<Fold
	class="whole"
	title={byQueue ? m.before_title_queue() : m.before_title()}
	{answer}
	bind:open
	bind:this={fold}
>
	<div class="before">
		{#if papers?.length}
			<p>{byQueue ? m.before_lede_queue() : m.before_lede()}</p>
			<ul>
				{#each papers as paper (`${paper.item}-${paper.userId}`)}
					<li>
						<a href="{resolve('/(app)/finances')}#{placeOf(paper)}">
							{applicationItemLabel(paper.item, locale)}{#if named}, {nameOf(paper)}{/if}
						</a>
						<span class="muted small">{stateText(paper)}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p role="status">
				{answer}
				<a class="tap" href="{resolve('/(app)/finances')}#ready-title">{m.before_list()}</a>
			</p>
			{#if !papers}
				<button type="button" class="secondary" disabled={asking} onclick={() => void askAgain()}>
					{m.autosave_retry()}
				</button>
			{/if}
		{/if}
		{#if note}
			<p>
				<a class="tap" href="#landlord" onclick={onlandlord}>{m.landlord_asks_title()}</a>
				<br />
				{note.answer}
			</p>
		{/if}
	</div>
</Fold>

<style>
	.before {
		max-width: 65ch;
	}

	p {
		margin: 0 0 0.6rem;
		text-wrap: pretty;
	}

	ul {
		margin: 0 0 0.6rem;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.6rem;
		padding-bottom: 0.5rem;
	}

	/* Tall enough for a thumb, and never over the next one, as .tap's would be. What is wrong
	   with the paper, on a line of its own when there is no room, stays close to its name. */
	li a {
		display: inline-block;
		margin-bottom: -0.5rem;
		padding-block: 0.7rem;
		hyphens: auto;
		overflow-wrap: anywhere;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
