<script lang="ts">
	// Questions the answer suggests asking next (issue #156); a tap asks one.
	import { m } from '#lib/paraglide/messages.js';

	let { questions, onask }: { questions: string[]; onask: (question: string) => void } = $props();
</script>

<div class="follow-ups">
	<p class="box-label" id="follow-ups-label">{m.ask_follow_ups()}</p>
	<ul aria-labelledby="follow-ups-label">
		{#each questions as question (question)}
			<li>
				<button type="button" class="secondary" onclick={() => onask(question)}>{question}</button>
			</li>
		{/each}
	</ul>
</div>

<style>
	.follow-ups {
		max-width: 40rem;
	}

	p {
		margin: 0;
	}

	ul {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0.25rem 0 0;
		padding: 0;
	}

	li {
		margin: 0;
	}

	button {
		text-transform: none;
		letter-spacing: 0;
		font-family: var(--font-body);
		font-weight: 400;
		text-align: left;
	}
</style>
