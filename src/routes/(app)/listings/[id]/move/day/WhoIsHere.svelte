<script lang="ts">
	// Who has come to a part that is on or next, ticked by the members (spec 7.19, issue #456).
	import { comerSays, type Comer, type DayPart } from '#lib/day-screen.ts';
	import { partName } from '#lib/invite.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	let {
		part,
		named = false,
		counted = true,
		lateSays,
		earlier,
		ontick
	}: {
		part: DayPart;
		/** Two parts are on at once, so each says which it is. */
		named?: boolean;
		/** The number is said above, as on a fold. */
		counted?: boolean;
		lateSays: (time: string) => string;
		/** They have come to another part today. */
		earlier: (one: Comer) => boolean;
		ontick: (one: Comer, here: boolean) => void;
	} = $props();

	const language = $derived(getLocale());
	const here = $derived(part.coming.filter(({ here_at }) => here_at).length);
</script>

<div class="who" role="group" aria-label={m.day_here_for({ part: partName(part, language) })}>
	{#if counted}
		<p>
			<strong>{m.day_here_count({ here, count: part.coming.length })}</strong>{#if named}, {partName(
					part,
					language
				)}{/if}
		</p>
	{/if}
	<ul>
		{#each part.coming as one (one.id)}
			<li>
				<label>
					<input
						class="visually-hidden"
						type="checkbox"
						checked={!!one.here_at}
						onchange={(event) => ontick(one, event.currentTarget.checked)}
					/>
					<span class="box" class:on={one.here_at}>
						{#if one.here_at}
							<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.5 5 9l4.5-6" /></svg>
						{/if}
					</span>
					<span>
						{comerSays(part, one, language, lateSays)}{#if earlier(one)}<span class="muted">
								&nbsp;· {m.day_here_earlier()}
							</span>{/if}
					</span>
				</label>
			</li>
		{/each}
	</ul>
</div>

<style>
	.who {
		margin-bottom: 0.5rem;
	}

	p {
		margin: 0;
		font-size: 1.05rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
	}

	/* The whole row is the target, for a hand in a glove. */
	label {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-height: 2.75rem;
		margin: 0;
		font-size: 1.05rem;
		font-weight: 400;
	}

	.box {
		flex: none;
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 1.6rem;
		border: 2px solid var(--color-accent);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.box.on {
		border-color: var(--color-success);
	}

	.box svg {
		width: 1.1rem;
		height: 1.1rem;
		fill: none;
		stroke: var(--color-success);
		stroke-width: 2;
	}

	input:focus-visible + .box {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}
</style>
