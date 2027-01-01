<script lang="ts">
	import { distanceText, formatNumber } from '#lib/listings/labels.ts';
	import { DEFAULT_NOTICE_MONTHS, suggestedDate } from '#lib/move-plan.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import { rankExamples, EVEN_WEIGHTS, VISITOR_DEFAULTS } from '#lib/visitor.ts';

	/**
	 * What people run into when they rent and move, each beside the thing in the app
	 * that answers it (spec 7.22). Everything else the app does is in AllHelp.svelte.
	 */

	/** The example that fits the page's own wishes best: the one a phone would tell of. */
	const [{ home, result }] = rankExamples(VISITOR_DEFAULTS, EVEN_WEIGHTS);

	// The app's own dates for moving in on 15 April with the usual notice.
	const MOVE_IN = '2027-04-15';
	const plan = (
		[
			{ kind: 'notice', task: m.move_task_notice, who: 'Alex' },
			{ kind: 'movers', task: m.move_task_movers, who: 'Kim' },
			{ kind: 'insurance', task: m.move_task_insurance, who: 'Alex' }
		] as const
	).map((row) => ({
		...row,
		day:
			suggestedDate(
				{ kind: row.kind, notice_months: DEFAULT_NOTICE_MONTHS },
				MOVE_IN,
				'2027-01-04'
			) ?? MOVE_IN
	}));
	const date = (day: string) =>
		new Intl.DateTimeFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB', {
			day: 'numeric',
			month: 'short',
			timeZone: 'UTC'
		}).format(new Date(day));
</script>

<section class="problems" aria-labelledby="problems-title">
	<div class="inner">
		<h2 id="problems-title">{m.welcome_problems_title()}</h2>
		<p class="intro">{m.welcome_problems_intro()}</p>

		<div class="grid">
			<article>
				<h3>{m.welcome_problem_late()}</h3>
				<div>
					<p>{m.welcome_problem_late_text()}</p>
					<p class="small">{m.welcome_problem_late_how()}</p>
				</div>
				<div class="thing notice">
					<span class="icon"><HouseKey lit /></span>
					<div>
						<p class="strong">{m.alert_title({ score: result.score })}</p>
						<p>
							{m.alert_rent({ rent: formatNumber(home.rent) })} · {m.alert_rooms({
								rooms: home.rooms
							})} · {home.address}, {distanceText(home.km)}
						</p>
					</div>
				</div>
			</article>

			<article>
				<h3>{m.welcome_problem_scam()}</h3>
				<p>{m.welcome_problem_scam_text()}</p>
				<div class="thing warning">
					<p class="strong">{m.warning_title()}: {m.warning_keys_by_post().toLocaleLowerCase()}</p>
					<blockquote>{m.welcome_problem_scam_quote()}</blockquote>
					<p>{m.warning_do_pay()}</p>
				</div>
			</article>

			<article class="wide">
				<div>
					<h3>{m.welcome_problem_sofa()}</h3>
					<p>{m.welcome_problem_sofa_text()}</p>
					<p class="small">{m.welcome_problem_sofa_how()}</p>
				</div>
				<div class="thing plan">
					<!-- One unit is one centimetre. -->
					<svg viewBox="-12 -12 674 404" role="img" aria-label={m.welcome_problem_sofa_picture()}>
						<rect class="floor" width="650" height="380" />
						<path class="window" d="M330 0h200M650 120v140" />
						<path
							class="wall"
							d="M0 210V0h330M530 0h120v120M650 260v120H0V300M170 0v60M170 140v240M0 210v0"
						/>
						<path class="door" d="M170 140h80a80 80 0 0 0-80-80M0 300h90a90 90 0 0 0-90-90" />
						<rect class="piece" x="250" y="20" width="60" height="34" />
						<rect class="piece" x="400" y="180" width="110" height="60" />
						<path class="way" d="M12 255H60Q90 255 90 225V130Q90 100 120 100H148" />
						<path class="stuck" d="M156 86l28 28M184 86l-28 28" />
						<rect class="piece sofa" x="345" y="280" width="220" height="90" />
						<text x="455" y="322">{m.welcome_problem_sofa_name()}</text>
						<text class="size" x="455" y="354">220 × 90</text>
						<text x="84" y="350">{m.welcome_problem_sofa_hall()}</text>
						<text x="455" y="120">{m.welcome_problem_sofa_room()}</text>
						<text class="size" x="88" y="74">80 cm</text>
					</svg>
					<!-- As text too: the drawing's own labels do not grow with the reader's text. -->
					<p class="measures">{m.welcome_problem_sofa_measures()}</p>
					<p class="verdict">
						<span class="stamp">{m.way_stamp_no()}</span>
						<!-- The app's own answer to these measures (plan-way.spec.ts). -->
						{m.way_no_door({
							least: 85,
							place: m.way_door_between({
								one: m.welcome_problem_sofa_hall(),
								other: m.welcome_problem_sofa_room()
							}),
							width: m.way_cm({ cm: 80 })
						})}
					</p>
				</div>
			</article>

			<article>
				<h3>{m.welcome_problem_rent()}</h3>
				<p>{m.welcome_problem_rent_text()}</p>
				<div class="thing dates">
					<p class="strong">{m.move_in_on_day({ date: date(MOVE_IN) })}</p>
					<ul>
						{#each plan as { day, task, who } (day)}
							<li>
								<span class="figure">{date(day)}</span>
								<span class="task">{task()}</span>
								<span class="who">{who}</span>
							</li>
						{/each}
					</ul>
				</div>
			</article>

			<article>
				<h3>{m.welcome_problem_box()}</h3>
				<p>{m.welcome_problem_box_text()}</p>
				<div class="thing box">
					<p class="search">
						<svg class="lens" viewBox="0 0 20 20" aria-hidden="true">
							<path d="M13 13l5 5M8.5 15a6.5 6.5 0 1 0 0-13a6.5 6.5 0 0 0 0 13z" />
						</svg>
						<span class="visually-hidden">{m.boxes_search()}:</span>
						<span class="query">{m.welcome_problem_box_search()}</span>
					</p>
					<div class="label">
						<span class="visually-hidden">{m.boxes_number({ number: 7 })}</span>
						<!-- The room's letter, framed as on the printed label (label-pdf.ts). -->
						<span class="letter" aria-hidden="true">{m.welcome_problem_box_room().charAt(0)}</span>
						<span class="number" aria-hidden="true">7</span>
						<div>
							<span class="room">{m.welcome_problem_box_room()}</span>
							<span class="stamp status">{m.boxes_mark_open_first()}</span>
						</div>
					</div>
				</div>
			</article>
		</div>
		<p class="small">{m.welcome_problems_note()}</p>
	</div>
</section>

<style>
	section {
		max-width: none;
		padding-block: clamp(4rem, 9vw, 8rem) 0;
	}

	.inner {
		width: 100%;
		max-width: calc(var(--wide) + 2 * var(--gutter));
		margin-inline: auto;
		padding-inline: var(--gutter);
	}

	h2 {
		margin: 0 0 1rem;
		font-size: clamp(2.1rem, 1.4rem + 2.6vw, 3.6rem);
		line-height: 1.06;
		letter-spacing: 0;
		text-transform: none;
		overflow-wrap: break-word;
	}

	h3 {
		max-width: 24ch;
		margin: 0 0 0.6rem;
		font-size: clamp(1.6rem, 1.35rem + 1vw, 2.2rem);
		line-height: 1.12;
		letter-spacing: 0;
		text-transform: none;
		text-wrap: balance;
		hyphens: auto;
		hyphenate-limit-chars: 12;
		overflow-wrap: break-word;
	}

	p {
		max-width: 58ch;
		margin: 0;
		text-wrap: pretty;
	}

	.intro {
		font-size: 1.2rem;
	}

	.small {
		color: var(--color-muted);
		font-size: 0.95rem;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: clamp(3rem, 6vw, 5.5rem) clamp(2rem, 6vw, 6rem);
		margin: clamp(2rem, 4vw, 3.5rem) 0 2rem;
	}

	/* What is shown stands on one line across the row, however long the text is. */
	article:not(.wide) {
		display: grid;
		grid-row: span 3;
		grid-template-rows: subgrid;
		row-gap: 0;
		align-items: start;
	}

	.wide {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
		gap: 1.5rem clamp(2rem, 6vw, 6rem);
		align-items: center;
	}

	article .small {
		margin-top: 0.75rem;
	}

	.thing {
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		background: var(--color-surface);
		hyphens: auto;
		hyphenate-limit-chars: 12;
		overflow-wrap: anywhere;
	}

	article:not(.wide) .thing {
		width: 100%;
		max-width: 32rem;
		margin-top: 1.4rem;
	}

	.strong {
		font-weight: 700;
	}

	/* A push notification */
	.notice {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.9rem;
		padding: 0.9rem 1rem;
	}

	/* Under the icon when large text leaves no room beside it. */
	.notice > div {
		flex: 1 1 10rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.notice .icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 3rem;
		height: 3rem;
		border-radius: var(--radius);
		background: var(--color-shell);
		color: var(--color-shell-text);
	}

	/* The app's warning slip */
	.warning {
		padding: 0.9rem 1rem;
		border-color: var(--color-error);
		background: var(--color-warn-tint);
	}

	.warning .strong {
		color: var(--color-error);
	}

	blockquote {
		margin: 0.35rem 0 0.6rem;
		quotes: auto;
		font-style: italic;
		text-wrap: balance;
	}

	blockquote::before {
		content: open-quote;
	}

	blockquote::after {
		content: close-quote;
	}

	/* The drawing */
	.plan {
		padding: clamp(0.75rem, 2vw, 1.5rem);
	}

	svg {
		display: block;
		width: 100%;
		height: auto;
	}

	.floor {
		fill: var(--color-bg);
	}

	.wall,
	.window,
	.door,
	.way {
		fill: none;
		stroke: var(--color-text);
	}

	.wall {
		stroke-width: 12;
		stroke-linecap: square;
	}

	.window {
		stroke-width: 4;
	}

	.door {
		stroke-width: 2;
	}

	.way {
		stroke: var(--color-error);
		stroke-width: 6;
		stroke-dasharray: 14 10;
	}

	/* Where the sofa stops */
	.stuck {
		fill: none;
		stroke: var(--color-error);
		stroke-width: 8;
		stroke-linecap: round;
	}

	.piece {
		fill: var(--color-surface);
		stroke: var(--color-text);
		stroke-width: 2;
	}

	.sofa {
		stroke: var(--color-carbon);
		stroke-width: 5;
	}

	text {
		fill: var(--color-text);
		font-family: var(--font-label);
		font-size: 28px;
		font-weight: 700;
		text-anchor: middle;
	}

	text.size {
		fill: var(--color-carbon);
		font-family: var(--font-carbon);
		font-size: 26px;
	}

	.measures {
		margin-top: 0.75rem;
	}

	.verdict {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
		max-width: none;
		margin-top: 0.6rem;
	}

	/* The moving plan */
	.dates .strong {
		padding: 0.75rem 1rem;
		border-bottom: 2px dashed var(--color-keyline);
	}

	.dates ul {
		margin: 0;
		padding: 0.35rem 1rem;
		list-style: none;
	}

	.dates li {
		display: flex;
		flex-wrap: wrap;
		gap: 0 0.75rem;
		align-items: baseline;
		padding-block: 0.45rem;
	}

	.figure {
		color: var(--color-carbon);
		font-family: var(--font-carbon);
		font-weight: 700;
	}

	.dates .figure {
		width: 4.6rem;
	}

	.dates .task {
		flex: 1 1 8rem;
		min-width: 0;
		hyphens: auto;
		overflow-wrap: anywhere;
	}

	.who {
		color: var(--color-muted);
	}

	/* The search, and the label on the box it finds */
	.thing.box {
		border: 0;
		background: none;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		max-width: none;
		padding: 0.65rem 0.9rem;
		border: 1px solid var(--color-field);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.query {
		min-width: 0;
	}

	.lens {
		flex: none;
		width: 1.15rem;
		fill: none;
		stroke: var(--color-muted);
		stroke-width: 2;
		stroke-linecap: round;
	}

	.label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1.25rem;
		margin-top: 0.75rem;
		padding: 0.6rem 1.25rem;
		border: 2px dashed var(--color-keyline);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.letter {
		min-width: 4.25rem;
		margin-block: 0.4rem;
		padding-inline: 0.6rem;
		border: 3px solid currentColor;
		font-family: var(--font-label);
		font-size: 3.5rem;
		font-weight: 700;
		line-height: 1.2;
		text-align: center;
	}

	.number {
		color: var(--color-carbon);
		font-family: var(--font-carbon);
		font-size: 5rem;
		font-weight: 700;
		line-height: 1.02;
	}

	.room {
		display: block;
		margin-bottom: 0.4rem;
		font-family: var(--font-label);
		font-size: 1.6rem;
		font-weight: 700;
		line-height: 1.1;
	}

	.label .stamp {
		white-space: normal;
	}

	@media (max-width: 62rem) {
		.wide {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	@media (max-width: 45rem) {
		/* The drawing shrinks with the screen, so its labels are set larger in it, and it
		   keeps its width when enlarged text widens everything else. */
		.plan {
			padding: min(0.75rem, 3vw);
		}

		text {
			font-size: 38px;
		}

		text.size {
			font-size: 34px;
		}

		.grid {
			grid-template-columns: minmax(0, 1fr);
			gap: 3rem;
		}

		article:not(.wide) {
			display: block;
		}
	}
</style>
