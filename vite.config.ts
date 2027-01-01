import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { RESIZED_HOSTS, THUMBNAIL_WIDTH } from './src/lib/listings/image-service.ts';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// /offline and /slow stand in at whatever address did not come: with paths relative to
			// that address their scripts and styles are not found.
			paths: { relative: false },
			// The root layout registers it, and not on a page that a link opens.
			serviceWorker: { register: false },
			// Run server code in Frankfurt, next to the Supabase database (eu-central-1)
			// and the household in Sweden. The default, iad1 in the US, added a
			// transatlantic round trip to every database query on every page.
			adapter: adapter({
				regions: ['fra1'],
				// Small listing photos (src/lib/listings/images.ts). A photo at an
				// address never changes, so keep each rendition a month.
				images: {
					sizes: [THUMBNAIL_WIDTH],
					domains: RESIZED_HOSTS,
					formats: ['image/webp'],
					minimumCacheTTL: 60 * 60 * 24 * 31
				}
			})
		}),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
			emitTsDeclarations: true
		})
	],
	server: {
		// Let the dev server answer through `tailscale serve` (MagicDNS names
		// end in .ts.net). A leading dot allows every subdomain.
		allowedHosts: ['.ts.net']
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
