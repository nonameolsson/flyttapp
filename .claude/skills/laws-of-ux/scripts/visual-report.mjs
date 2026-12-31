#!/usr/bin/env node
// Shoots a before and an after picture of each finding of a Laws of UX audit, and writes one
// self-contained HTML page where the person ticks the findings to apply.
//
//   node visual-report.mjs <findings.json> [--out <dir>]
//
// The "after" picture is a preview: the finding's `preview.css` and `preview.js` are injected
// into the live page, so the source is not touched. Needs Playwright with a Chromium
// (`require('playwright')` must resolve from the current directory or this script's).
// Set PLAYWRIGHT_CHROMIUM to a Chromium binary to use one other than Playwright's own.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = 'Usage: node visual-report.mjs <findings.json> [--out <dir>]';
let input;
let outArg;
for (const args = process.argv.slice(2); args.length > 0; ) {
	const arg = args.shift();
	if (arg === '--out') {
		outArg = args.shift();
		if (!outArg) {
			console.error(`--out needs a folder. ${USAGE}`);
			process.exit(2);
		}
	} else if (!input && !arg.startsWith('--')) input = arg;
	else {
		console.error(`Unknown argument ${arg}. ${USAGE}`);
		process.exit(2);
	}
}
if (!input) {
	console.error(USAGE);
	process.exit(2);
}
const out = resolve(outArg ?? join(dirname(resolve(input)), 'laws-of-ux-report'));

function loadPlaywright() {
	for (const base of [process.cwd(), import.meta.dirname]) {
		try {
			return createRequire(join(base, 'noop.js'))('playwright');
		} catch {
			// try the next base
		}
	}
	console.error('Playwright is not installed here. Run `npm install --no-save playwright` and `npx playwright install chromium`.');
	process.exit(2);
}

const audit = JSON.parse(await readFile(input, 'utf8'));
const findings = audit.findings ?? [];
await mkdir(out, { recursive: true });

const { chromium } = loadPlaywright();
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});

const HIGHLIGHT = 'outline: 3px solid #e5484d !important; outline-offset: 2px !important;';

// a finding's own url, viewport and colour scheme, else the audit's
function pageSettings(finding) {
	const [width, height] = (finding.viewport ?? audit.viewport ?? '1280x800').split('x').map(Number);
	return { url: finding.url ?? audit.url, width, height, colorScheme: finding.colorScheme ?? audit.colorScheme ?? 'light' };
}

// the crop around a target's box, inside the viewport; null when nothing of it is on screen
function cropAround(box, pad, width, height) {
	if (!box) return null;
	const x = Math.max(0, box.x - pad);
	const y = Math.max(0, box.y - pad);
	const w = Math.min(width, box.x + box.width + pad) - x;
	const h = Math.min(height, box.y + box.height + pad) - y;
	return w >= 1 && h >= 1 ? { x, y, width: w, height: h } : null;
}

// shoots one picture of a finding; returns { file } or { problem } saying why there is none
async function shoot(finding, which) {
	const { url, width, height, colorScheme } = pageSettings(finding);
	if (!url) return { problem: 'the finding names no url' };
	const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme });
	const page = await context.newPage();
	try {
		await page.goto(url, { waitUntil: 'load' });
		// a page that keeps a stream open (server-sent events, polling) never goes network-idle, so wait a little at most
		await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
		if (finding.setup) await page.evaluate(finding.setup);
		if (which === 'after') {
			if (finding.preview?.css) await page.addStyleTag({ content: finding.preview.css });
			if (finding.preview?.js) await page.evaluate(finding.preview.js);
		}
		// the first visible match: a page can hold hidden copies of the same element
		const target = finding.selector ? page.locator(`${finding.selector} >> visible=true`).first() : null;
		if (target) {
			if ((await target.count()) === 0) return { problem: `no visible element matches ${finding.selector}` };
			await target.scrollIntoViewIfNeeded({ timeout: 5000 });
			await target.evaluate((el, style) => el.setAttribute('style', `${el.getAttribute('style') ?? ''};${style}`), HIGHLIGHT);
		}
		await page.waitForTimeout(250);
		const file = join(out, `${finding.id}-${which}.png`);
		const clip = target ? cropAround(await target.boundingBox(), finding.pad ?? 48, width, height) : null;
		await page.screenshot(clip ? { path: file, clip } : { path: file });
		return { file };
	} catch (error) {
		console.error(`Finding ${finding.id}, ${which}: ${error.message}`);
		return { problem: error.message.split('\n')[0] };
	} finally {
		await context.close();
	}
}

const shots = [];
for (const finding of findings) {
	const before = await shoot(finding, 'before');
	const hasPreview = Boolean(finding.preview?.css || finding.preview?.js);
	const after = hasPreview ? await shoot(finding, 'after') : { problem: finding.noPreviewReason ?? 'the finding gives no preview of its fix' };
	shots.push({ finding, before, after });
	console.log(`Finding ${finding.id}: before ${before.file ? 'shot' : `missing (${before.problem})`}, after ${after.file ? 'shot' : `missing (${after.problem})`}`);
}
await browser.close();

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// a picture as an inlined <img>, with its width-to-height ratio read from the PNG header
async function picture(shot, alt) {
	if (!shot.file) return { html: '', ratio: 0 };
	const png = await readFile(shot.file);
	return { html: `<img alt="${esc(alt)}" src="data:image/png;base64,${png.toString('base64')}">`, ratio: png.readUInt32BE(16) / png.readUInt32BE(20) };
}

const cards = [];
for (const { finding: f, before, after } of shots) {
	const beforePic = await picture(before, `Before: ${f.title}`);
	const afterPic = await picture(after, `After: ${f.title}`);
	const beforeCell = beforePic.html || `<p class="none">No before picture: ${esc(before.problem)}.</p>`;
	const afterCell = afterPic.html || `<p class="none">No after picture: ${esc(after.problem)}.</p>`;
	// a wide crop (a table row) is unreadable at half width, so its pair stacks
	const wide = Math.max(beforePic.ratio, afterPic.ratio) > 4;
	cards.push(`<article class="card sev-${esc((f.severity ?? '').toLowerCase())}">
  <header>
    <label><input type="checkbox" value="${esc(f.id)}"> Apply</label>
    <span class="sev">${esc(f.severity)}</span>
    <h2>${esc(f.id)}. ${esc(f.title)}</h2>
    <p class="meta">${f.lawUrl ? `<a href="${esc(f.lawUrl)}" target="_blank" rel="noopener">${esc(f.law)}</a>` : esc(f.law)} · <code>${esc(f.where)}</code></p>
  </header>
  <dl>
    <dt>What is wrong</dt><dd>${esc(f.wrong)}</dd>
    <dt>Expected</dt><dd>${esc(f.expected)}</dd>
  </dl>
  <div class="pair${wide ? ' stack' : ''}"><figure><figcaption>Before</figcaption>${beforeCell}</figure><figure><figcaption>After (preview)</figcaption>${afterCell}</figure></div>
</article>`);
}

const counts = ['High', 'Medium', 'Low'].map((s) => `${findings.filter((f) => f.severity === s).length} ${s}`).join(' · ');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Laws of UX audit: ${esc(audit.target)}</title>
<style>
  :root { color-scheme: light dark; --bg: #fbfaf8; --card: #fff; --ink: #222; --muted: #666; --line: #e4e2dd; --high: #c4373c; --medium: #9a6a00; --low: #5b6470; }
  @media (prefers-color-scheme: dark) { :root { --bg: #161615; --card: #1f1f1e; --ink: #e8e7e3; --muted: #a09f99; --line: #33332f; --high: #ff6b70; --medium: #e0a83a; --low: #9aa3ad; } }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, sans-serif; }
  main { max-width: 1100px; margin: 0 auto; padding: 32px 24px 120px; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  .lede { color: var(--muted); margin: 0 0 24px; }
  .card { background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--low); border-radius: 8px; padding: 20px 24px; margin: 0 0 20px; }
  .card.sev-high { border-left-color: var(--high); } .card.sev-medium { border-left-color: var(--medium); }
  header { display: grid; grid-template-columns: auto auto 1fr; gap: 4px 12px; align-items: baseline; }
  header h2 { font-size: 17px; margin: 0; } header .meta { grid-column: 1 / -1; margin: 0; color: var(--muted); font-size: 13px; }
  header label { font-weight: 600; cursor: pointer; display: flex; gap: 6px; align-items: center; padding: 4px 0; }
  header input { width: 18px; height: 18px; }
  .sev { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--low); }
  .sev-high .sev { color: var(--high); } .sev-medium .sev { color: var(--medium); }
  dl { display: grid; grid-template-columns: 9em 1fr; gap: 6px 16px; margin: 16px 0; }
  dt { font-weight: 600; } dd { margin: 0; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .pair.stack { grid-template-columns: 1fr; }
  figure { margin: 0; } figcaption { font-size: 12px; font-weight: 600; color: var(--muted); margin-bottom: 6px; text-transform: uppercase; letter-spacing: .04em; }
  figure img { max-width: 100%; border: 1px solid var(--line); border-radius: 6px; display: block; }
  .meta a { color: inherit; }
  .none { color: var(--muted); font-style: italic; }
  .bar { position: fixed; left: 0; right: 0; bottom: 0; background: var(--card); border-top: 1px solid var(--line); padding: 12px 24px; display: flex; gap: 16px; align-items: center; justify-content: center; }
  .bar button { font: inherit; font-weight: 600; padding: 10px 18px; border-radius: 6px; border: 0; background: #5753c6; color: #fff; cursor: pointer; }
  .bar output { color: var(--muted); }
  .bar input { flex: 1; min-width: 0; font: inherit; padding: 9px 10px; border: 1px solid var(--line, #ccc); border-radius: 6px; background: transparent; color: inherit; }
  @media (max-width: 720px) { .pair { grid-template-columns: 1fr; } dl { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<main>
  <h1>Laws of UX audit: ${esc(audit.target)}</h1>
  <p class="lede">${esc(findings.length)} findings (${esc(counts)}). Tick the ones to apply, then copy your choice and paste it back to Claude. After pictures are previews made in the browser; the real fix goes into the code.</p>
  ${cards.join('\n  ')}
</main>
<div class="bar"><output id="chosen"></output><input id="said" readonly aria-label="Your choice, to paste back to Claude"><button id="copy" type="button">Copy my choice</button></div>
<script>
  const boxes = [...document.querySelectorAll('input[type=checkbox]')];
  const chosen = document.getElementById('chosen');
  const choice = () => boxes.filter((b) => b.checked).map((b) => b.value);
  const text = () => choice().length ? 'Apply Laws of UX findings ' + choice().join(', ') : 'Apply none of the Laws of UX findings';
  const said = document.getElementById('said');
  const show = () => { chosen.textContent = choice().length + ' of ' + boxes.length + ' chosen'; said.value = text(); };
  boxes.forEach((b) => b.addEventListener('change', show)); show();
  // The page often opens in a sandboxed frame, where the Clipboard API is missing or refused and prompt() is blocked,
  // so the choice always stands in a field to copy by hand, and the button falls back to copying the field's selection.
  const copied = (how) => { chosen.textContent = how ? 'Copied. Paste it back to Claude.' : 'Select the text in the field and copy it.'; };
  document.getElementById('copy').addEventListener('click', async () => {
    said.focus(); said.select();
    try { await navigator.clipboard.writeText(text()); return copied(true); } catch {}
    try { return copied(document.execCommand('copy')); } catch { copied(false); }
  });
</script>
</body>
</html>
`;
const report = join(out, 'report.html');
await writeFile(report, html);
console.log(`Report: ${pathToFileURL(report).href}`);
