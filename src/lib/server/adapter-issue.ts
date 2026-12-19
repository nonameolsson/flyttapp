import type { Landlord } from '#lib/landlords.ts';

/**
 * Landlord adapter requests (spec 5, 7.10). When an admin adds a landlord the
 * app cannot fetch yet, the app opens a GitHub issue with the label below;
 * `.github/workflows/landlord-adapter.yml` then has Claude check the
 * landlord's terms and build the adapter on a branch (see
 * docs/landlord-adapters.md).
 *
 * The repository is public: an issue holds only the landlord's catalog entry
 * (id, name, municipality, website), never anything about a household or a
 * member.
 */

export const ADAPTER_LABEL = 'landlord-adapter';

/** The repository the issues go to. */
export const REPOSITORY = 'nonameolsson/flyttapp';

/** The issue title; the id in it is how an earlier issue for the same landlord is found. */
export function adapterIssueTitle(landlord: Pick<Landlord, 'id' | 'name'>): string {
	return `Landlord adapter: ${oneLine(landlord.name)} (${landlord.id})`;
}

/** Whether an issue title is the adapter request for this landlord id. */
export function isAdapterIssueFor(title: string, id: string): boolean {
	return title.startsWith('Landlord adapter: ') && title.endsWith(`(${id})`);
}

/** Text typed in a form, kept on one line and without Markdown that could add links or mentions. */
function oneLine(text: string): string {
	return text
		.replace(/[`<>[\]@#]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

/** The issue body: the landlord and what Claude should do with it. */
export function adapterIssueBody(landlord: Landlord, repository = REPOSITORY): string {
	const website = landlord.website ?? 'not known: find it first, and stop if you cannot';
	return [
		'A landlord was added to the catalog on /admin/landlords, and the app cannot fetch its homes yet.',
		'',
		`- **Landlord id:** \`${landlord.id}\``,
		`- **Name:** ${oneLine(landlord.name)}`,
		`- **Municipality:** ${oneLine(landlord.municipality)}`,
		`- **Website:** ${landlord.website ? `<${landlord.website}>` : website}`,
		'',
		'## Task',
		'',
		`Build a listing source adapter for this landlord, named \`${landlord.id}\`, by following [docs/landlord-adapters.md](https://github.com/${repository}/blob/main/docs/landlord-adapters.md) step by step.`,
		'',
		'1. Check the terms first: the site\'s terms of use and robots.txt. If either forbids automated reading of the vacancies, or the vacancies sit behind a login or a paid queue, **stop**: write no code, and explain what you found and where. A landlord that is "link only" is a fine outcome.',
		'2. Otherwise build the adapter, its tests and the other files the guide lists, and run the checks it names.',
		'3. Never put names, contact details or other personal data in the code, the tests or the pull request: the repository is public. Use made-up sample data in fixtures.'
	].join('\n');
}

export type AdapterRequest =
	/** No GITHUB_ISSUES_TOKEN is set, so nothing was sent. */
	{ status: 'off' } | { status: 'opened' | 'exists'; url: string } | { status: 'failed' };

type Issue = { title: string; html_url: string; pull_request?: unknown };

/**
 * Opens the adapter issue for a landlord, unless one (open or closed) already
 * exists. Never throws: a failure is logged and the admin's change stands.
 */
export async function requestAdapter(
	landlord: Landlord,
	token: string | undefined,
	fetcher: typeof fetch = fetch,
	repository = REPOSITORY
): Promise<AdapterRequest> {
	if (!token) return { status: 'off' };
	const api = `https://api.github.com/repos/${repository}/issues`;
	const headers = {
		accept: 'application/vnd.github+json',
		authorization: `Bearer ${token}`,
		'x-github-api-version': '2022-11-28',
		'user-agent': 'Flyttapp'
	};
	try {
		const list = await fetcher(
			`${api}?labels=${ADAPTER_LABEL}&state=all&per_page=100&sort=created&direction=desc`,
			{ headers }
		);
		if (!list.ok) throw new Error(`listing issues answered HTTP ${list.status}`);
		const issues = (await list.json()) as Issue[];
		const earlier = issues.find(
			(issue) => !issue.pull_request && isAdapterIssueFor(issue.title, landlord.id)
		);
		if (earlier) return { status: 'exists', url: earlier.html_url };

		const created = await fetcher(api, {
			method: 'POST',
			headers: { ...headers, 'content-type': 'application/json' },
			body: JSON.stringify({
				title: adapterIssueTitle(landlord),
				body: adapterIssueBody(landlord, repository),
				labels: [ADAPTER_LABEL]
			})
		});
		if (!created.ok) throw new Error(`creating the issue answered HTTP ${created.status}`);
		const issue = (await created.json()) as Issue;
		return { status: 'opened', url: issue.html_url };
	} catch (error) {
		console.error(
			`Opening the adapter issue for ${landlord.id} failed:`,
			error instanceof Error ? error.message : error
		);
		return { status: 'failed' };
	}
}
