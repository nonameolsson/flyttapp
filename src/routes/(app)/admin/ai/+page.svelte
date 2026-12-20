<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The form whose request is running: its button is disabled until the answer comes back. */
	let pending = $state<string | null>(null);

	function submitting(key: string): SubmitFunction {
		return () => {
			pending = key;
			return async ({ update }) => {
				await update({ reset: false });
				pending = null;
			};
		};
	}

	const enabled = $derived(data.overview?.enabled ?? true);
	const remakeError = $derived(
		form && 'remakeError' in form
			? {
					invalid: m.admin_ai_remake_invalid,
					no_key: m.admin_ai_no_key,
					switched_off: m.admin_ai_remake_off,
					not_found: m.admin_ai_remake_not_found,
					no_text: m.admin_ai_remake_no_text,
					failed: m.admin_ai_remake_failed
				}[form.remakeError ?? 'failed']()
			: null
	);
</script>

<svelte:head>
	<title>{m.admin_nav_ai()} · {m.admin_title()} · {m.app_name()}</title>
</svelte:head>

<h1>{m.admin_nav_ai()}</h1>
<p class="muted">{m.admin_ai_intro()}</p>

<section class="card" aria-labelledby="admin-ai-status">
	<h2 id="admin-ai-status">{m.admin_ai_status_title()}</h2>
	<ul class="checks">
		<li>
			<code>ANTHROPIC_API_KEY</code>
			{#if data.keySet}
				<span class="stamp good">{m.admin_env_set()}</span>
			{:else}
				<span class="badge muted">{m.admin_env_off()}</span>
			{/if}
		</li>
		<li>
			{m.admin_ai_switch_label()}
			{#if enabled}
				<span class="stamp good">{m.admin_ai_on()}</span>
			{:else}
				<span class="stamp">{m.admin_ai_off()}</span>
			{/if}
		</li>
	</ul>
	{#if !data.keySet}
		<p class="muted small">{m.admin_ai_no_key()}</p>
	{/if}
	<form method="POST" action="?/toggle" use:enhance={submitting('toggle')}>
		<input type="hidden" name="enabled" value={enabled ? 'false' : 'true'} />
		<button
			type="submit"
			class={enabled ? 'secondary' : undefined}
			disabled={pending === 'toggle' || !data.overview}
		>
			{enabled ? m.admin_ai_turn_off() : m.admin_ai_turn_on()}
		</button>
	</form>
	<p class="muted small">{m.admin_ai_switch_hint()}</p>
	{#if form && 'toggleError' in form}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
	<p class="muted small">
		{m.admin_ai_models({
			small: data.models.small,
			large: data.models.large,
			calls: data.callsPerRun
		})}
	</p>
</section>

<section class="card" aria-labelledby="admin-ai-summaries">
	<h2 id="admin-ai-summaries">{m.admin_ai_summaries_title()}</h2>
	{#if data.overview}
		<dl class="figures">
			<div>
				<dt>{m.admin_ai_last_24h()}</dt>
				<dd class="figure">{data.overview.summaries_24h}</dd>
			</div>
			<div>
				<dt>{m.admin_ai_last_7d()}</dt>
				<dd class="figure">{data.overview.summaries_7d}</dd>
			</div>
			<div>
				<dt>{m.admin_ai_total()}</dt>
				<dd class="figure">{data.overview.summaries_total}</dd>
			</div>
			<div>
				<dt>{m.admin_ai_pending()}</dt>
				<dd class="figure">{data.overview.pending}</dd>
			</div>
		</dl>
	{:else}
		<p class="muted">{m.error_generic()}</p>
	{/if}
	<p class="muted small">{m.admin_ai_spend_hint()}</p>
</section>

<section class="card" aria-labelledby="admin-ai-remake">
	<h2 id="admin-ai-remake">{m.admin_ai_remake_title()}</h2>
	<form method="POST" action="?/remake" use:enhance={submitting('remake')}>
		<label>
			{m.admin_ai_remake_label()}
			<input name="listing" required autocomplete="off" />
		</label>
		<button type="submit" disabled={pending === 'remake'}>{m.admin_ai_remake_button()}</button>
	</form>
	<p class="muted small">{m.admin_ai_remake_hint()}</p>
	{#if remakeError}
		<p class="error" role="alert">{remakeError}</p>
	{/if}
	{#if form && 'remade' in form && form.remade}
		<div role="status">
			<p class="success">{m.admin_ai_remade({ count: form.remade.listings })}</p>
			<p>{form.remade.text}</p>
			{#if form.remade.flags.length > 0}
				<ul>
					{#each form.remade.flags as flag, i (i)}
						<li>
							{flag.text}{#if flag.quote}<q class="muted">{flag.quote}</q>{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</section>

<style>
	.figures {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
		gap: 0.75rem;
		margin: 0 0 0.5rem;
	}

	.figures dd {
		margin: 0;
		font-size: 1.5rem;
	}

	.figures dt {
		font-size: 0.85rem;
	}

	q {
		display: block;
		font-style: italic;
	}
</style>
