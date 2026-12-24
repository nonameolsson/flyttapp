import { ADAPTER_LABEL } from '#lib/landlord-evidence.ts';
import type { Landlord } from '#lib/landlords.ts';

/**
 * Landlord adapter requests (spec 5, 7.10). When an admin adds a landlord the
 * app cannot fetch yet, the app opens a GitHub issue that Nightjar, running on
 * the owner's Mac, picks up by itself: it checks the landlord's terms and builds
 * the adapter as a draft pull request (see docs/landlord-adapters.md).
 *
 * The repository is public: an issue holds only the landlord's catalog entry
 * (id, name, municipality, website), never anything about a household or a
 * member.
 */

/**
 * Nightjar's Go: "build this". Nightjar takes an issue only when it has this
 * label and is assigned to the person whose machine it runs on. The admin's tap
 * on "add" or "ask for an adapter" is the Go; nothing else in the app gives one.
 */
export const GO_LABEL = 'factory-go';

/** The repository the issues go to. */
export const REPOSITORY = 'nonameolsson/flyttapp';

/** Whose Nightjar builds the adapters: the repository's owner. */
const BUILDER = REPOSITORY.split('/')[0];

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

/**
 * The issue body: the landlord and what to build. Nightjar reads the Workflow
 * line (factory.json) and refuses an issue without acceptance criteria, and
 * `scripts/landlords/evidence.mjs` reads the list, so keep their form.
 */
export function adapterIssueBody(landlord: Landlord, repository = REPOSITORY): string {
	const website = landlord.website ?? 'not known: find it first, and stop if you cannot';
	return [
		'**Workflow:** landlord-adapter',
		'',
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
		'3. Never put names, contact details or other personal data in the code, the tests or the pull request: the repository is public. Use made-up sample data in fixtures.',
		'',
		'## Acceptance criteria',
		'',
		`- [ ] The section 5 row for \`${landlord.id}\` in docs/SPEC.md says what robots.txt and the terms allow, with the date they were read`,
		`- [ ] An adapter named \`${landlord.id}\` maps every vacancy in the evidence into the common listing model`,
		'- [ ] Its tests use made-up homes and cover parsing, mapping, `keyFor`, an empty list, a changed layout and an HTTP error',
		'- [ ] The adapter is registered in every file that step 2 of the guide lists'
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
				labels: [ADAPTER_LABEL, GO_LABEL],
				assignees: [BUILDER]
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
