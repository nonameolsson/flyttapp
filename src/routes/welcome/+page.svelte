<script module lang="ts">
	/** Whether the page has been shown in this tab: Back from signing in shows it as it was. */
	let seen = false;
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { isAgency, LANDLORD_ADAPTERS } from '#lib/landlords.ts';
	import { factorHint, factorLabel, formatNumber, sourceLabel } from '#lib/listings/labels.ts';
	import { scoreReasons } from '#lib/listings/score-reasons.ts';
	import { joinList } from '#lib/listings/search-chips.ts';
	import { arrive } from '#lib/motion/arrive.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Factor } from '#lib/scoring.ts';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import {
		EXAMPLE_HOMES,
		LANDLORD_PLACES,
		rankExamples,
		scoreExample,
		SEVERAL_TOWNS,
		VISITOR_DEFAULTS,
		VISITOR_FACTORS,
		weightFields,
		type VisitorFactor
	} from '#lib/visitor.ts';
	import ExampleTag from './ExampleTag.svelte';
	import { followsPointer } from './lamp.ts';
	import ScoreFigure from './ScoreFigure.svelte';
	import { Sentence } from './sentence.svelte.ts';
	import SentenceForm from './SentenceForm.svelte';
	import { hang } from './transitions.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const sentence = untrack(() => new Sentence(form, data.wishes, data.picked));
	const roomsMin = $derived(sentence.roomsMin);
	const rentMax = $derived(sentence.rentMax);
	let startForm: { focusRent: () => void };

	/** Coming back to the page finds it lit and hung up: it is only shown happening once. */
	const again = seen;
	const arriving = (...args: Parameters<typeof arrive>) => (again ? undefined : arrive(...args));

	/** The lamp is lit for someone who has just come, not again on the way back. */
	let evening = $state(untrack(() => !again && !form && !data.wishes));

	const hint = (factor: VisitorFactor) =>
		factor === 'size' ? m.welcome_size_hint() : factorHint[factor]();

	const ranked = $derived(rankExamples({ roomsMin, rentMax }, sentence.weights));
	const first = $derived(ranked[0]);
	const reasons = $derived(scoreReasons(first.result.factors));
	/** With every slider at zero the score is an even 50, which needs saying (scoring.ts). */
	const noWeight = $derived(VISITOR_FACTORS.every((factor) => sentence.weights[factor] === 0));

	const flipping = $derived({
		duration: prefersReducedMotion.current ? 0 : 420,
		easing: cubicOut
	});

	const sources = $derived([
		'Qasa',
		'Boio',
		...(sentence.picked?.landlords ?? []).map(({ id, name }) =>
			id in sourceLabel && !isAgency(id) ? sourceLabel[id as keyof typeof sourceLabel]() : name
		)
	]);
	/** The signs that are read in the visitor's own town. */
	const local = $derived(new Set(sentence.picked?.landlords.map(({ id }) => id)));
	const list = (items: string[]) =>
		new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(items);
	const names = (factors: Factor[]) =>
		joinList(factors.map((factor) => factorLabel[factor]().toLocaleLowerCase()));

	// One home for two people, always by the page's first wishes.
	const shared = EXAMPLE_HOMES[1];
	const pair = [
		{
			name: 'Alex',
			says: m.welcome_together_alex,
			weights: { price: 10, size: 2, condition: 2, outdoor: 0, distance: 9, freshness: 2 }
		},
		{
			name: 'Kim',
			says: m.welcome_together_kim,
			weights: { price: 2, size: 9, condition: 6, outdoor: 10, distance: 2, freshness: 1 }
		}
	].map((person) => ({
		...person,
		score: scoreExample(shared, VISITOR_DEFAULTS, person.weights).score
	}));

	/** The two scores count up as the halves of the tag come together. */
	let met = $state(true);

	const steps = [
		{
			stamp: m.status_new,
			kind: 'new',
			text: m.welcome_after_new_text
		},
		{
			stamp: m.status_applied,
			kind: 'status',
			text: m.welcome_after_applied_text
		},
		{
			stamp: m.status_viewing_booked,
			kind: 'status',
			text: m.welcome_after_viewing_text
		},
		{
			stamp: m.status_signed,
			kind: 'good',
			text: m.welcome_after_signed_text
		}
	];

	// Once lit, it is over: a stamp that comes later lands at once, by itself.
	onMount(() => {
		seen = true;
		const timer = setTimeout(() => (evening = false), 2000);
		return () => clearTimeout(timer);
	});

	// The installed app is for members: signed out it asks them to sign in.
	onMount(() => {
		if (matchMedia('(display-mode: standalone), (display-mode: minimal-ui)').matches) {
			void goto(resolve('/login'), { replaceState: true });
		} else if (form) {
			// Sent before the page could ask: the server has refused the rent.
			startForm.focusRent();
		}
	});

	const pageTitle = $derived(`${m.app_name()}: ${m.welcome_title().toLocaleLowerCase()}`);
</script>

<svelte:head>
	<title>{pageTitle}</title>
	<meta name="description" content={m.welcome_description()} />
	<link rel="canonical" href="{data.origin}/welcome" />
	<meta property="og:type" content="website" />
	<meta property="og:title" content={pageTitle} />
	<meta property="og:description" content={m.welcome_description()} />
	<meta property="og:url" content="{data.origin}/welcome" />
	<meta property="og:image" content="{data.origin}/og.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

{#snippet up()}
	{#if noWeight}{m.welcome_why_even()}{:else if reasons.up.length > 0}
		{m.feed_reasons_up({ factors: names(reasons.up) })}{/if}
{/snippet}

{#snippet why()}
	{@render up()}
	{#if !noWeight && reasons.down.length > 0}{m.feed_reasons_down({
			factors: names(reasons.down)
		})}{/if}
{/snippet}

<!-- What the app reads in the visitor's town, or why it cannot say. -->
{#snippet townSources()}
	{#if sentence.picked}
		{m.welcome_sources_town({ town: sentence.picked.name, sources: list(sources) })}
	{:else if sentence.unsure === 'shared'}
		{m.welcome_town_shared({ town: sentence.town.trim() })}
	{:else if sentence.unsure === 'unknown'}
		{m.welcome_town_unknown({ town: sentence.town.trim() })}
	{:else}
		{m.welcome_sources_ask()}
	{/if}
{/snippet}

<!-- Moving anything ends the lighting of the lamp: what follows lands at once. -->
<svelte:window oninput={() => (evening = false)} />

<header class="top" class:evening>
	<span class="brand"><HouseKey lit />{m.app_name()}</span>
	<form method="POST" action="?/language">
		<input type="hidden" name="language" value={getLocale() === 'sv' ? 'en' : 'sv'} />
		<!-- The sentence goes along, so that it is still filled in. -->
		<input type="hidden" name="name" value={sentence.town} />
		<input type="hidden" name="town_id" value={sentence.townId ?? ''} />
		<input type="hidden" name="rooms_min" value={sentence.roomsMin} />
		<input type="hidden" name="rent_max" value={sentence.rentMax} />
		{#each weightFields(sentence.weights) as [name, value] (name)}
			<input type="hidden" {name} {value} />
		{/each}
		<button type="submit" class="link" lang={getLocale() === 'sv' ? 'en' : 'sv'}>
			{m.welcome_language_other()}
		</button>
	</form>
	<a href={resolve('/login')}>{m.login_title()}</a>
</header>

<main class="welcome">
	<section class="start" class:evening aria-labelledby="welcome-title">
		<div class="light" {@attach followsPointer}><span></span></div>
		<h1 id="welcome-title" class="visually-hidden">{m.welcome_title()}</h1>
		<SentenceForm {sentence} place="start" bind:this={startForm}>
			<p class="lead-line">{m.welcome_lead()}</p>
			<div class="go">
				<button type="submit">{m.welcome_start()}</button>
				<div>
					<p class="promise">{m.welcome_promise()}</p>
					<p>{m.welcome_intro()}</p>
					<p class="town-sources live" aria-live="polite">{@render townSources()}</p>
				</div>
			</div>
		</SentenceForm>
		<p class="made-up">{m.welcome_examples_note()}</p>
	</section>

	<section class="examples" class:evening aria-labelledby="examples-title">
		<h2 id="examples-title" class="visually-hidden">{m.welcome_examples_label()}</h2>
		<ul>
			{#each ranked as { home, result }, place (home.id)}
				<li animate:flip={flipping} style:--place={place}>
					<ExampleTag {home} {result} {roomsMin} />
				</li>
			{/each}
		</ul>
		<p class="note live">{m.welcome_examples_change()}</p>
	</section>

	<section class="why wrap" aria-labelledby="why-title">
		<div>
			<h2 id="why-title">{m.welcome_why_title()}</h2>
			<p class="live">{m.welcome_why_text()}</p>
		</div>
		<div class="order" aria-live="polite">
			<p class="order-label">{m.welcome_why_top()}</p>
			<p class="lead">
				<!-- Another home in the lead shows its own score at once: it only counts from its own. -->
				<span class="figure">
					{#key first.home.id}<ScoreFigure score={first.result.score} />{/key}
				</span>
				<span class="of">{m.welcome_score_of()}</span>
				{#key first.home.id}
					<span class="sign" in:hang>{first.home.address}</span>
				{/key}
			</p>
			<p class="reasons beside">{@render why()}</p>
			<!-- On a phone the card follows the sliders, so it says why in one line. -->
			<p class="reasons brief" aria-hidden="true">
				{#if noWeight}{m.welcome_why_even_brief()}{:else}{@render up()}{/if}
			</p>
			<p class="order-label">{m.welcome_why_order()}</p>
			<ol start="2">
				{#each ranked.slice(1) as { home, result } (home.id)}
					<li animate:flip={flipping}>
						<span class="figure">
							<ScoreFigure score={result.score} />
						</span>
						<span class="sign">{home.address}</span>
					</li>
				{/each}
			</ol>
		</div>
		<div class="sliders">
			{#each VISITOR_FACTORS as factor (factor)}
				<label class="slider">
					<span class="slider-head">
						<span>{factorLabel[factor]()} <span class="hint">{hint(factor)}</span></span>
						<output class="carbon">{sentence.weights[factor]}</output>
					</span>
					<input type="range" min="0" max="10" step="1" bind:value={sentence.weights[factor]} />
				</label>
			{/each}
		</div>
		<p class="reasons below live">{@render why()}</p>
		<!-- For whoever is convinced here: it sends the sentence at the top. -->
		<button type="submit" form="start" class="midway">{m.welcome_start()}</button>
	</section>

	<section class="sources" aria-labelledby="sources-title">
		<div class="wrap">
			<div>
				<h2 id="sources-title">{m.welcome_sources_title()}</h2>
				<p>{m.welcome_sources_text()}</p>
				<p class="town-sources live">{@render townSources()}</p>
				<p>{m.welcome_sources_paste()}</p>
			</div>
			<ul class:local={local.size > 0} {@attach arriving('.sign', 25)}>
				{#each [sourceLabel.qasa(), sourceLabel.boio()] as name (name)}
					<li class="sign big">{name}</li>
				{/each}
				{#each LANDLORD_ADAPTERS as id (id)}
					{@const at = LANDLORD_PLACES[id as keyof typeof LANDLORD_PLACES]}
					<li class="sign" class:here={local.has(id)}>
						{sourceLabel[id]()}
						{#if at}
							<span class="at">{at === SEVERAL_TOWNS ? m.welcome_sources_several() : at}</span>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	</section>

	<section class="after" aria-labelledby="after-title">
		<div class="wrap">
			<h2 id="after-title">{m.welcome_after_title()}</h2>
			<ol {@attach arriving('.stamp', 90)}>
				{#each steps as step (step.stamp)}
					<li>
						<h3><span class="stamp {step.kind}">{step.stamp()}</span></h3>
						<p>{step.text()}</p>
					</li>
				{/each}
			</ol>
		</div>
	</section>

	<section class="together" aria-labelledby="together-title">
		<div class="wrap">
			<h2 id="together-title">{m.welcome_together_title()}</h2>
			<p class="together-text">{m.welcome_together_text()}</p>
			<div
				class="two-scores"
				{@attach arriving('.person, .middle', 0, {
					onwait: () => (met = false),
					onarrive: () => (met = true)
				})}
			>
				{#each pair as person (person.name)}
					<div class="person">
						<span class="stub-label">{person.name}</span>
						<span class="figure">
							<ScoreFigure score={person.score} shown={met ? person.score : 0} slow />
						</span>
						<p>{person.says()}</p>
					</div>
				{/each}
				<div class="middle">
					<span class="sign">{shared.address}</span>
					<dl class="fact-boxes">
						<div>
							<dt class="box-label">{m.listing_box_rent()}</dt>
							<dd>{formatNumber(shared.rent)}</dd>
						</div>
						<div>
							<dt class="box-label">{m.listing_field_rooms()}</dt>
							<dd>{shared.rooms}</dd>
						</div>
						<div>
							<dt class="box-label">{m.listing_box_size()}</dt>
							<dd>{shared.size}</dd>
						</div>
					</dl>
				</div>
			</div>
			<p class="note">{m.welcome_together_note()}</p>
		</div>
	</section>

	<section class="stored wrap" aria-labelledby="stored-title">
		<h2 id="stored-title">{m.welcome_stored_title()}</h2>
		<div>
			<p class="never">{m.welcome_stored_never()}</p>
			<ul>
				<li>{m.welcome_stored_landlord()}</li>
				<li>{m.welcome_stored_tracking()}</li>
				<li>{m.welcome_stored_delete()}</li>
				<li>{m.welcome_who()}</li>
			</ul>
			<p><a href={resolve('/privacy')}>{m.welcome_stored_link()}</a></p>
		</div>
	</section>

	<section class="end" aria-labelledby="end-title" {@attach arriving('.light', 0)}>
		<div class="light"><span></span></div>
		<div class="wrap">
			<h2 id="end-title" class="visually-hidden">{m.welcome_end_title()}</h2>
			<SentenceForm {sentence} place="end">
				<p class="town-sources live" aria-live="polite">{@render townSources()}</p>
				<p>{m.welcome_end_text()}</p>
				<button type="submit">{m.welcome_start()}</button>
			</SentenceForm>
		</div>
	</section>
</main>

<footer>
	<span>{m.app_name()}</span>
	<a href={resolve('/privacy')}>{m.privacy_title()}</a>
	<a href={resolve('/login')}>{m.login_title()}</a>
</footer>

<style>
	:global(:root:has(main.welcome)) {
		background: var(--color-shell);
		--gutter: max(clamp(1.1rem, 4vw, 3.5rem), env(safe-area-inset-left));
		--wide: 82rem;
	}

	/* The installed app goes on to signing in: nothing of this page flashes by. */
	@media (display-mode: standalone), (display-mode: minimal-ui) {
		.top,
		main.welcome,
		footer {
			visibility: hidden;
		}
	}

	main.welcome {
		max-width: none;
		margin: 0;
		padding: 0;
		background: var(--color-bg);
		font-size: 1.0625rem;
	}

	/* The app's cards and forms keep a reading width; here a section is a whole field. */
	section {
		max-width: none;
	}

	.wrap,
	.start :global(form),
	.examples,
	.top {
		width: 100%;
		max-width: calc(var(--wide) + 2 * var(--gutter));
		margin-inline: auto;
		padding-inline: var(--gutter);
	}

	h2 {
		max-width: 22ch;
		margin: 0 0 1rem;
		font-size: clamp(2.1rem, 1.4rem + 2.6vw, 3.6rem);
		line-height: 1.06;
		letter-spacing: 0;
		text-transform: none;
		overflow-wrap: break-word;
	}

	p {
		margin: 0 0 0.9rem;
		max-width: 62ch;
		text-wrap: pretty;
	}

	/* The shell: header and sentence are one field */
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 clamp(1rem, 3vw, 2rem);
		padding-block: 0.6rem;
		color: var(--color-shell-text);
	}

	/* Above the light, which reaches up behind it */
	.top {
		position: relative;
		z-index: 1;
	}

	.top form {
		margin: 0 0 0 auto;
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		font-family: var(--font-label);
		font-size: 1.25rem;
		font-weight: 700;
		letter-spacing: 0.14em;
		text-transform: uppercase;
	}

	.top a,
	.top button.link,
	footer a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		color: var(--color-shell-text);
		font-family: var(--font-label);
		font-size: 1.05rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		line-height: 1.5;
		text-decoration: none;
	}

	@media (hover: hover) {
		.top a:hover,
		.top button.link:hover,
		footer a:hover {
			text-decoration: underline;
		}
	}

	.top :focus-visible,
	.start :focus-visible,
	.after :focus-visible,
	.end :focus-visible,
	footer :focus-visible {
		outline: 3px solid var(--color-light);
		outline-offset: 3px;
	}

	.start,
	.end {
		position: relative;
		background: var(--color-shell);
		color: var(--color-shell-text);
	}

	/* The rule is lit from the lamp's side: unlit underneath, lamplight on top. */
	.start {
		border-bottom: 6px solid color-mix(in srgb, var(--color-rule) 30%, var(--color-shell));
	}

	.start::after {
		content: '';
		position: absolute;
		inset: auto 0 -6px;
		height: 6px;
		background: var(--color-rule);
		transform-origin: left;
	}

	/* Lamplight on the shell: from the logo's window at the top of the page, from
	   the rule at the end of it. Weak enough for the smallest text on it. */
	.light {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}

	.start .light {
		--lamp-x: calc(max(var(--gutter), (100% - var(--wide)) / 2) + 2rem);
		--lamp-y: 10rem;
		top: -12rem;
	}

	.light span {
		position: absolute;
		left: var(--lamp-x, 50%);
		top: var(--lamp-y, 0);
		width: max(76rem, 90vw);
		aspect-ratio: 1.5;
		margin: calc(max(76rem, 90vw) / -3) 0 0 calc(max(76rem, 90vw) / -2);
		background: radial-gradient(
			closest-side,
			color-mix(in srgb, var(--color-light) 13%, transparent),
			color-mix(in srgb, var(--color-light) 7%, transparent) 45%,
			transparent
		);
	}

	.start :global(form),
	.end .wrap {
		position: relative;
	}

	.start :global(form) {
		padding-block: clamp(0.75rem, 5vw, 4.5rem) 0;
	}

	.go {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 1.1rem 2rem;
		margin-top: clamp(1.1rem, 2.4vw, 1.9rem);
	}

	/* What the app does, before anything is asked for. */
	.lead-line {
		max-width: 52ch;
		margin: clamp(1.1rem, 2.4vw, 1.9rem) 0 0;
		font-size: clamp(1.15rem, 1rem + 0.7vw, 1.5rem);
		font-weight: 500;
		line-height: 1.35;
	}

	/* Said above the tags, which lie half over the shell. */
	.made-up {
		position: relative;
		width: 100%;
		max-width: calc(var(--wide) + 2 * var(--gutter));
		margin: 0 auto;
		padding: clamp(1.25rem, 3vw, 2.5rem) var(--gutter) 3.1rem;
		color: var(--color-shell-text);
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.03em;
	}

	.go button,
	.midway,
	.end button {
		flex: none;
		min-height: 3.5rem;
		padding: 0.8rem 1.6rem;
		font-size: 1.25rem;
		letter-spacing: 0.03em;
		text-transform: none;
	}

	.go > div {
		flex: 1 1 18rem;
		min-width: 0;
	}

	.go p {
		margin: 0;
		color: var(--color-shell-muted);
	}

	.go .promise,
	.go .town-sources {
		color: var(--color-shell-text);
		font-weight: 500;
	}

	.go .promise {
		margin-bottom: 0.25rem;
	}

	/* Room for two lines, so that picking a town does not push the tags down. */
	.go .town-sources {
		min-height: 2lh;
		margin-top: 0.4rem;
	}

	/* The tags lie across the lamplight between the shell and the paper */
	.examples ul {
		position: relative;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 1.25rem;
		margin: -2.6rem 0 0;
		padding: 0;
		list-style: none;
	}

	/* The feed's own rule for large text: the stub is torn off along the top. */
	.examples li {
		container: tag / inline-size;
	}

	.note {
		margin: 1rem 0 0;
		color: var(--color-muted);
		font-size: 0.95rem;
	}

	.figure {
		color: var(--color-carbon);
		font-family: var(--font-carbon);
		font-weight: 700;
	}

	.sign {
		display: inline-block;
		padding: 0.05rem 0.5rem;
		border-radius: var(--radius);
		background: var(--color-text);
		color: var(--color-surface);
		font-family: var(--font-label);
		font-size: 1.35rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		line-height: 1.45;
		text-transform: uppercase;
		/* A long name breaks rather than leaving the screen when text is large. */
		max-width: 100%;
		hyphens: auto;
		overflow-wrap: anywhere;
	}

	/* Why */
	.why {
		container: why / inline-size;
		display: grid;
		grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
		grid-template-rows: auto auto 1fr;
		gap: 1.25rem clamp(2rem, 6vw, 6rem);
		align-items: start;
		padding-block: clamp(4rem, 9vw, 8rem);
	}

	.order {
		grid-area: 1 / 2 / span 3;
	}

	.sliders {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem 2rem;
		align-self: start;
	}

	.slider .hint {
		display: block;
		color: var(--color-muted);
		font-family: var(--font-body);
		font-size: 0.9rem;
		font-weight: 400;
		letter-spacing: 0;
	}

	.midway {
		justify-self: start;
		align-self: start;
	}

	.order {
		padding: clamp(1.25rem, 3vw, 2.25rem);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.order p {
		max-width: none;
	}

	.order-label {
		margin: 0;
		color: var(--color-muted);
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.02em;
	}

	.lead {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1.25rem;
		margin: 0 0 0.4rem;
	}

	.lead .figure {
		font-size: clamp(5rem, 9vw, 7.5rem);
		line-height: 1.02;
	}

	.lead .sign {
		font-size: 1.6rem;
	}

	.reasons.beside {
		/* Room for two lines, so that the card keeps its height while a slider moves. */
		min-height: calc(2lh + 1.1rem + 2px);
		padding-bottom: 1.1rem;
		border-bottom: 2px dashed var(--color-keyline);
	}

	.reasons.below,
	.reasons.brief {
		display: none;
	}

	/* What the figure is out of, small on its line. */
	.lead .of {
		margin-left: -0.9rem;
		color: var(--color-muted);
		font-family: var(--font-carbon);
		font-size: 1.35rem;
		font-weight: 400;
	}

	.order ol {
		margin: 0.4rem 0 0;
		padding: 0;
		list-style: none;
	}

	.order li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.9rem;
		padding-block: 0.3rem;
	}

	.order li .figure {
		min-width: 2ch;
		font-size: 1.6rem;
	}

	/* Sources: a wall of street signs */
	.sources {
		padding-block: clamp(3.5rem, 7vw, 6.5rem);
		background: var(--color-surface);
		border-block: 1px solid var(--color-border);
	}

	.sources .wrap {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
		gap: 2rem clamp(2rem, 6vw, 6rem);
		align-items: center;
	}

	.sources ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.sources .sign.big {
		flex: 1 1 max(40%, 8.5rem);
		padding: 0.3rem 1rem;
		font-size: clamp(2.6rem, 6vw, 5rem);
		line-height: 1.2;
	}

	/* Where it lets homes, for whoever does not know the name. */
	.sources .at {
		padding-left: 0.35em;
		font-size: 0.8em;
		font-weight: 400;
		letter-spacing: 0.02em;
		text-transform: none;
	}

	/* With a town picked, its own signs stay painted and the others are outlines. */
	.sources .local .sign:not(.here, .big) {
		background: transparent;
		outline: 1px solid var(--color-keyline);
		outline-offset: -1px;
		color: var(--color-text);
	}

	.sources .town-sources {
		font-weight: 500;
	}

	/* Afterwards: one paper strip on the shell, torn into four */
	.after {
		padding-block: clamp(4rem, 8vw, 7.5rem);
		background: var(--color-shell);
		color: var(--color-shell-text);
	}

	.after ol {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		margin: clamp(1.5rem, 3vw, 2.75rem) 0 0;
		padding: 0;
		border-radius: var(--radius);
		background: var(--color-surface);
		color: var(--color-text);
		list-style: none;
	}

	.after li {
		padding: 1.75rem 1.5rem 1.5rem;
	}

	.after li + li {
		border-left: 2px dashed var(--color-keyline);
	}

	.after .stamp {
		max-width: 100%;
		white-space: normal;
		hyphens: auto;
		overflow-wrap: anywhere;
		font-size: 1.35rem;
	}

	.after h3 {
		margin: 0 0 1.1rem;
	}

	.after li p {
		margin: 0;
		hyphens: auto;
		hyphenate-limit-chars: 12;
		overflow-wrap: anywhere;
	}

	/* Together: one tag with a score at each end, torn along its perforations. Each
	   part carries its own paper, so that the ends can come from their own sides. */
	.together {
		padding-block: clamp(4rem, 8vw, 7.5rem);
		overflow-x: clip;
	}

	.together .wrap {
		container: scores / inline-size;
	}

	.two-scores {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 1fr);
		margin-top: clamp(1.5rem, 3vw, 2.5rem);
	}

	.two-scores > * {
		border: 1px solid var(--color-keyline);
		background: var(--color-surface);
	}

	.person {
		border-right: 0;
		border-radius: var(--radius) 0 0 var(--radius);
	}

	.person + .person {
		border-right: 1px solid var(--color-keyline);
		border-left: 0;
		border-radius: 0 var(--radius) var(--radius) 0;
	}

	.person {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 1.5rem 1.25rem;
		text-align: center;
	}

	.person .stub-label {
		font-size: 1.2rem;
		letter-spacing: 0.06em;
	}

	.person .figure {
		font-size: clamp(4.5rem, 11vw, 9rem);
		line-height: 1.02;
	}

	.person p {
		margin: 0.25rem 0 0;
		max-width: 26ch;
	}

	.middle {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		grid-area: 1 / 2;
		padding: 1.5rem;
		border-inline: 2px dashed var(--color-keyline);
	}

	.middle .sign {
		font-size: clamp(1.6rem, 3vw, 2.4rem);
	}

	.middle .fact-boxes {
		width: 100%;
		max-width: 23rem;
		margin-top: 1rem;
	}

	/* What is stored */
	.stored {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
		gap: 1rem clamp(2rem, 6vw, 6rem);
		padding-block: 0 clamp(4rem, 8vw, 7.5rem);
	}

	.never {
		font-size: 1.35rem;
		font-weight: 500;
		line-height: 1.4;
		hyphens: auto;
		hyphenate-limit-chars: 16;
		overflow-wrap: anywhere;
	}

	.stored a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.stored ul {
		margin: 0 0 1rem;
		padding: 0;
		border-top: 1px solid var(--color-border);
		list-style: none;
	}

	.stored li {
		padding-block: 0.7rem;
		border-bottom: 1px solid var(--color-border);
	}

	.end {
		padding-block: clamp(4rem, 9vw, 8rem);
		border-top: 6px solid var(--color-rule);
	}

	.end .town-sources {
		min-height: 2lh;
		margin-block: 1.5rem 0.4rem;
		font-weight: 500;
	}

	.end button {
		margin-top: 0.75rem;
	}

	footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1.75rem;
		padding: 0.75rem max(var(--gutter), (100% - var(--wide)) / 2)
			max(0.75rem, env(safe-area-inset-bottom));
		border-top: 1px solid color-mix(in srgb, var(--color-shell-text) 25%, transparent);
		background: var(--color-shell);
		color: var(--color-shell-muted);
	}

	footer span {
		margin-right: auto;
	}

	@media (max-width: 62rem) {
		.why,
		.sources .wrap,
		.stored {
			grid-template-columns: minmax(0, 1fr);
		}

		.examples ul {
			grid-template-columns: minmax(0, 1fr);
			gap: 0.75rem;
		}

		/* The answer stays in sight while the sliders below it are moved. */
		.why {
			display: block;
		}

		.order {
			position: sticky;
			top: max(0.5rem, env(safe-area-inset-top));
			z-index: 1;
			margin: 1.25rem 0 1.5rem;
			padding: 0.6rem 1rem;
		}

		/* It lies over the sliders, so it holds the order and one line of why; the
		   rest is said under them. */
		.reasons.beside,
		.order .order-label:not(:first-child) {
			display: none;
		}

		.reasons.brief {
			display: block;
			min-height: 1lh;
			margin: 0;
			font-size: 0.95rem;
		}

		.lead .of {
			font-size: 1rem;
		}

		.reasons.below {
			display: block;
			min-height: 3.2em;
			margin: 1.25rem 0;
		}

		.lead {
			margin: 0;
		}

		.lead .figure {
			font-size: 2.6rem;
		}

		.lead .sign {
			font-size: 1.35rem;
		}

		/* A slider reached with the keyboard stops below the card, with its name. */
		.slider input {
			scroll-margin-top: 15rem;
		}

		.order ol {
			display: flex;
			flex-wrap: wrap;
			gap: 0 1.25rem;
			margin: 0;
		}

		.order li {
			gap: 0.4rem;
			margin: 0;
		}

		.order li .figure {
			min-width: 0;
			font-size: 1.25rem;
		}

		.order li .sign {
			font-size: 1rem;
		}

		.after ol {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.after li:nth-child(3) {
			border-left: 0;
		}

		.after li:nth-child(n + 3) {
			border-top: 2px dashed var(--color-keyline);
		}
	}

	@media (max-width: 45rem) {
		.go > div {
			flex-basis: 100%;
		}

		.go button,
		.midway {
			width: 100%;
		}

		.two-scores {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.person {
			padding: 1.1rem 0.75rem;
			border-bottom: 0;
			border-radius: var(--radius) 0 0;
		}

		.person + .person {
			border-left: 2px dashed var(--color-keyline);
			border-radius: 0 var(--radius) 0 0;
		}

		.middle {
			grid-area: 2 / 1 / auto / span 2;
			border-inline: 1px solid var(--color-keyline);
			border-top: 2px dashed var(--color-keyline);
			border-radius: 0 0 var(--radius) var(--radius);
		}
	}

	@media (max-width: 34rem) {
		.sliders {
			grid-template-columns: minmax(0, 1fr);
		}

		.after ol {
			grid-template-columns: minmax(0, 1fr);
		}

		.after li {
			padding: 1.25rem 1.1rem;
		}

		.after li + li {
			border-top: 2px dashed var(--color-keyline);
			border-left: 0;
		}
	}

	/* A phone on its side, or large text: the answer would cover the sliders. The
	   container counts the text's size, which a media query does not. */
	@media (max-height: 36rem) {
		.order {
			position: static;
		}
	}

	@container why (max-width: 17rem) {
		.order {
			position: static;
		}
	}

	/* The two scores stand above each other when large text leaves no room beside. */
	@container scores (max-width: 16rem) {
		.two-scores {
			grid-template-columns: minmax(0, 1fr);
		}

		.person,
		.person + .person,
		.middle {
			grid-area: auto;
			border-inline: 1px solid var(--color-keyline);
		}

		.person + .person,
		.middle {
			border-top: 2px dashed var(--color-keyline);
		}
	}

	/* Motion (DESIGN.md, Motion, The public page). The lamp is lit once: the logo's
	   window, the light over the shell, the rule from left to right, and the tags it
	   reaches drop onto it and swing on their holes. Further down, what a section
	   shows does what it does in life when it is scrolled to (arrive.ts). */
	@media (prefers-reduced-motion: no-preference) {
		.top.evening :global(.house-key .window) {
			animation: window-lit 400ms ease-out backwards;
		}

		.start.evening .light span,
		.end .light:global(.arrived) span {
			animation: light-spreads 1200ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
		}

		.start.evening .light span {
			animation-delay: 120ms;
		}

		.start.evening::after {
			animation: rule-lit 900ms cubic-bezier(0.3, 0.6, 0.2, 1) 200ms backwards;
		}

		.examples.evening li :global(.coupon) {
			animation: tag-drops 900ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
			animation-delay: calc(320ms + var(--place) * 130ms);
		}

		.examples.evening li :global(.stamp) {
			animation: stamp-land 320ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
			animation-delay: calc(850ms + var(--place) * 130ms);
		}

		/* The signs and the light are not there yet. What holds text of its own is:
		   a stamp waits as it is held over the paper, the halves of the tag apart. */
		.sources .sign:global(.awaiting),
		.end .light:global(.awaiting) {
			opacity: 0;
		}

		.after .stamp:global(.awaiting) {
			transform: rotate(-8deg) scale(1.2);
		}

		.two-scores > :global(.awaiting) {
			transform: translateX(var(--from));
		}

		.sources .sign:global(.arrived) {
			animation: sign-hangs 520ms cubic-bezier(0.16, 1, 0.3, 1) var(--wait) backwards;
			transform-origin: top;
		}

		.after .stamp:global(.arrived) {
			animation: stamp-presses 320ms cubic-bezier(0.16, 1, 0.3, 1) var(--wait) backwards;
		}

		.two-scores > * {
			--from: calc(-1 * min(var(--gutter), 3rem));
		}

		.two-scores > :global(.arrived) {
			animation: half-joins 800ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
		}

		.two-scores > .person + .person {
			--from: min(var(--gutter), 3rem);
		}

		.two-scores > .middle {
			--from: 0px;
		}
	}

	/* Paper gets everything, scrolled to or not. */
	@media print {
		main :global(.awaiting) {
			opacity: 1 !important;
			transform: none !important;
		}
	}

	@keyframes window-lit {
		from {
			fill: transparent;
		}
	}

	@keyframes light-spreads {
		from {
			opacity: 0;
			scale: 0.15;
		}
	}

	@keyframes rule-lit {
		from {
			transform: scaleX(0);
		}
	}

	@keyframes tag-drops {
		0% {
			opacity: 0;
			transform: translateY(-1.75rem) rotate(-3deg);
		}
		35% {
			opacity: 1;
			transform: translateY(0) rotate(1.6deg);
		}
		60% {
			transform: rotate(-0.8deg);
		}
		82% {
			transform: rotate(0.3deg);
		}
	}

	@keyframes sign-hangs {
		from {
			opacity: 0;
			transform: perspective(40rem) rotateX(-85deg);
		}
		40% {
			opacity: 1;
		}
	}

	@keyframes half-joins {
		from {
			transform: translateX(var(--from));
		}
	}

	@keyframes stamp-presses {
		from {
			transform: rotate(-8deg) scale(1.2);
		}
	}

	/* Without JavaScript nothing is scored again, so nothing says that it is. */
	@media (scripting: none) {
		.sliders,
		.live {
			display: none;
		}
	}
</style>
