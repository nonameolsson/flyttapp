<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Everything the app helps with, by the stage a home is in (spec 7.22): each stage
	 * starts with the trouble it saves, then its strongest lines, with the rest under a
	 * fold that needs no JavaScript. A new feature gets a line here when members
	 * have it, never before.
	 */

	/** The stamps are pressed as the list is scrolled to (arrive.ts). */
	let { arriving }: { arriving: Attachment<HTMLElement> | undefined } = $props();

	const stages = [
		{
			stamp: m.status_new,
			kind: 'new',
			saves: m.welcome_all_new,
			top: [m.welcome_all_new_1, m.welcome_all_new_3, m.welcome_all_new_5],
			rest: [
				m.welcome_all_new_2,
				m.welcome_all_new_4,
				m.welcome_all_new_6,
				m.welcome_all_new_7,
				m.welcome_all_new_8
			]
		},
		{
			stamp: m.status_saved,
			kind: 'status',
			saves: m.welcome_all_saved,
			top: [m.welcome_all_saved_1, m.welcome_all_saved_2, m.welcome_all_saved_3],
			rest: [
				m.welcome_all_saved_4,
				m.welcome_all_saved_5,
				m.welcome_all_saved_6,
				m.welcome_all_saved_7,
				m.welcome_all_saved_8,
				m.welcome_all_saved_9,
				m.welcome_all_saved_10
			]
		},
		{
			stamp: m.status_applied,
			kind: 'status',
			saves: m.welcome_all_applied,
			top: [m.welcome_all_applied_1, m.welcome_all_applied_2],
			rest: [m.welcome_all_applied_3, m.welcome_all_applied_4, m.welcome_all_applied_5]
		},
		{
			stamp: m.status_viewing_booked,
			kind: 'status',
			saves: m.welcome_all_viewing,
			top: [m.welcome_all_viewing_2, m.welcome_all_viewing_3],
			rest: [m.welcome_all_viewing_1, m.welcome_all_viewing_4, m.welcome_all_viewing_5]
		},
		{
			stamp: m.status_offered,
			kind: 'status',
			saves: m.welcome_all_offered,
			top: [m.welcome_all_offered_1, m.welcome_all_offered_3],
			rest: [m.welcome_all_offered_2, m.welcome_all_offered_4]
		},
		{
			stamp: m.status_signed,
			kind: 'good',
			saves: m.welcome_all_signed,
			top: [m.welcome_all_signed_1, m.welcome_all_signed_4],
			rest: [m.welcome_all_signed_2, m.welcome_all_signed_3]
		}
	];
</script>

<ol class="stages" {@attach arriving}>
	{#each stages as { stamp, kind, saves, top, rest } (stamp)}
		<li>
			<h3>
				<span class="stamp {kind}">{stamp()}</span>
				<span class="saves">{saves()}</span>
			</h3>
			<div>
				<ul class="top">
					{#each top as line (line)}
						<li>{line()}</li>
					{/each}
				</ul>
				<details>
					<summary>
						<span class="more">{m.welcome_all_more({ count: rest.length })}</span>
						<span class="fewer">{m.welcome_all_fewer()}</span>
					</summary>
					<ul>
						{#each rest as line (line)}
							<li>{line()}</li>
						{/each}
					</ul>
				</details>
			</div>
		</li>
	{/each}
</ol>

<style>
	/* One paper strip on the shell, torn into the stages of a home. */
	.stages {
		margin: clamp(1.5rem, 3vw, 2.75rem) 0 0;
		padding: 0;
		border-radius: var(--radius);
		background: var(--color-surface);
		color: var(--color-text);
		list-style: none;
	}

	.stages > li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 2.2fr);
		gap: 1.25rem clamp(1.5rem, 4vw, 4rem);
		padding: clamp(1.4rem, 3vw, 2.25rem) clamp(1.1rem, 3vw, 2.25rem);
	}

	.stages > li + li {
		border-top: 2px dashed var(--color-keyline);
	}

	h3 {
		display: grid;
		gap: 0.9rem;
		justify-items: start;
		align-content: start;
		margin: 0;
		letter-spacing: 0;
		text-transform: none;
	}

	.stamp {
		max-width: 100%;
		white-space: normal;
		hyphens: auto;
		overflow-wrap: anywhere;
		font-size: 1.35rem;
	}

	.saves {
		max-width: 26ch;
		font-family: var(--font-body);
		font-size: 1.2rem;
		font-weight: 500;
		line-height: 1.35;
		text-wrap: pretty;
	}

	ul {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0 clamp(1.25rem, 3vw, 2.5rem);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.top {
		grid-template-columns: minmax(0, 1fr);
		font-size: 1.15rem;
	}

	.top li:first-child {
		padding-top: 0;
		border-top: 0;
	}

	summary {
		width: fit-content;
		min-height: 2.75rem;
		margin-top: 0.35rem;
		cursor: pointer;
		text-transform: none;
		font-size: 1.1rem;
		letter-spacing: 0.02em;
		color: var(--color-accent);
	}

	details[open] .more,
	details:not([open]) .fewer {
		display: none;
	}

	ul li {
		padding-block: 0.6rem;
		border-top: 1px solid var(--color-border);
		line-height: 1.4;
		text-wrap: pretty;
		overflow-wrap: break-word;
	}

	@media (max-width: 62rem) {
		.stages > li {
			grid-template-columns: minmax(0, 1fr);
		}

		.saves {
			max-width: none;
		}
	}

	@media (max-width: 45rem) {
		ul {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	/* A stamp waits as it is held over the paper. */
	@media (prefers-reduced-motion: no-preference) {
		.stamp:global(.awaiting) {
			transform: rotate(-8deg) scale(1.2);
		}

		.stamp:global(.arrived) {
			animation: stamp-presses 320ms cubic-bezier(0.16, 1, 0.3, 1) var(--wait) backwards;
		}
	}

	@keyframes stamp-presses {
		from {
			transform: rotate(-8deg) scale(1.2);
		}
	}
</style>
