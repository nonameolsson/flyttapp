import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COPY_CACHE, COPY_MAX_AGE_MS, filesOf, KEPT_AT } from './copy.ts';

describe('filesOf', () => {
	it('takes the files the page names and has loaded, each once', () => {
		const html =
			'<link href="/_app/immutable/assets/a.css"><script>import("/_app/immutable/entry/start.B-1_x.js")</script>';
		const loaded = [
			'https://app.test/_app/immutable/assets/a.css',
			'https://app.test/_app/immutable/assets/b.js',
			'https://app.test/fonts/barlow.woff2',
			'https://app.test/_app/env.js',
			'https://app.test/helpers/token/now',
			'https://other.test/_app/x.js'
		];
		expect(filesOf(html, loaded, 'https://app.test')).toEqual([
			'/_app/immutable/assets/a.css',
			'/_app/immutable/entry/start.B-1_x.js',
			'/_app/immutable/assets/b.js',
			'/fonts/barlow.woff2',
			'/_app/env.js'
		]);
	});
});

describe('the worker that shows the copy', () => {
	it('has the same name, header and time limit', () => {
		const worker = readFileSync('static/helpers-worker.js', 'utf8');
		expect(worker).toContain(`const CACHE = '${COPY_CACHE}';`);
		expect(worker).toContain(`const KEPT_AT = '${KEPT_AT}';`);
		const limit = /MAX_AGE_MS = ([\d *]+);/.exec(worker)?.[1] ?? '';
		expect(limit.split('*').reduce((all, n) => all * Number(n), 1)).toBe(COPY_MAX_AGE_MS);
	});
});
