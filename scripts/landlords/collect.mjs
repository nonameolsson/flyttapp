// Reads Boio's public landlord directory in a browser (see build-seed.mjs).
// A browser script, not a Node one: paste it into the console on https://boio.se. Reads one page a second; when
// window.__landlordsDone is true, run copy(JSON.stringify(window.__landlords)).
// Boio's robots.txt allows /hyra/ pages and disallows /api/, which this does
// not touch.
(async () => {
	const sitemap = await (await fetch('/sitemaps/rent-pages.xml')).text();
	const urls = [...sitemap.matchAll(/<loc>([^<]*\/hyra\/hyresvard\/[^/<]+)<\/loc>/g)].map(
		(m) => m[1]
	);
	window.__landlords = [];
	window.__landlordsDone = false;
	for (const url of urls) {
		try {
			const html = await (await fetch(url)).text();
			const doc = new DOMParser().parseFromString(html, 'text/html');
			const page = [...doc.querySelectorAll('script[type="application/ld+json"]')]
				.map((s) => {
					try {
						return JSON.parse(s.textContent);
					} catch {
						return null;
					}
				})
				.find((x) => x && x['@type'] === 'WebPage');
			const name =
				page?.about?.name ??
				(doc.querySelector('h1')?.textContent ?? '')
					.replace(/^Lediga lägenheter hos\s*/, '')
					.trim();
			// The official website sits beside the word "webbplats".
			let site = null;
			for (const a of doc.querySelectorAll('a[href^="http"]')) {
				const href = a.getAttribute('href');
				const around = a.textContent + (a.closest('dd,div')?.textContent ?? '');
				if (!/boio\.se/.test(href) && /webbplats/i.test(around)) {
					site = href;
					break;
				}
			}
			const towns = [
				...new Set(
					[...doc.querySelectorAll('main a[href^="/hyra/"]')]
						.map((a) => a.getAttribute('href'))
						.filter((href) => /^\/hyra\/[a-z0-9-]+$/.test(href) && href !== '/hyra/hyresvard')
						.map((href) => href.slice('/hyra/'.length))
				)
			];
			window.__landlords.push({ slug: url.split('/').pop(), name, site, towns });
		} catch (error) {
			console.warn(url, error);
		}
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	window.__landlordsDone = true;
})();
