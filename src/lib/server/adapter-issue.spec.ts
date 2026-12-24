import { describe, expect, it, vi } from 'vitest';
import { evidenceRequest } from '#lib/landlord-evidence.ts';
import {
	adapterIssueBody,
	adapterIssueTitle,
	isAdapterIssueFor,
	requestAdapter
} from './adapter-issue.ts';

const landlord = {
	id: 'exempelbostader_ab',
	name: 'Exempelbostäder AB',
	municipality: 'Exempelstad',
	website: 'https://exempelbostader.example'
};

describe('adapter issue text', () => {
	it('names the landlord and its id in the title', () => {
		expect(adapterIssueTitle(landlord)).toBe(
			'Landlord adapter: Exempelbostäder AB (exempelbostader_ab)'
		);
		expect(isAdapterIssueFor(adapterIssueTitle(landlord), 'exempelbostader_ab')).toBe(true);
		expect(isAdapterIssueFor(adapterIssueTitle(landlord), 'bostader_ab')).toBe(false);
	});

	it('holds only the catalog entry and points to the guide', () => {
		const body = adapterIssueBody(landlord);
		expect(body).toContain('`exempelbostader_ab`');
		expect(body).toContain('Exempelstad');
		expect(body).toContain('<https://exempelbostader.example>');
		expect(body).toContain(
			'https://github.com/nonameolsson/flyttapp/blob/main/docs/landlord-adapters.md'
		);
	});

	it('has what Nightjar needs to build it', () => {
		const body = adapterIssueBody(landlord);
		expect(body).toMatch(/^\*\*Workflow:\*\* landlord-adapter$/m);
		expect(body).toMatch(/^## Acceptance criteria\n\n- \[ \] /m);
	});

	it('can be read back by the script that reads the site', () => {
		expect(evidenceRequest(adapterIssueBody(landlord))).toEqual({
			website: new URL('https://exempelbostader.example/'),
			also: [],
			municipality: 'Exempelstad'
		});
		expect(evidenceRequest(adapterIssueBody({ ...landlord, website: null })).website).toBeNull();
	});

	it('keeps typed text from adding mentions, links or extra lines', () => {
		const typed = { ...landlord, name: 'Evil @someone [x](https://x.example)\n# Heading' };
		expect(adapterIssueTitle(typed)).toBe(
			'Landlord adapter: Evil someone x(https://x.example) Heading (exempelbostader_ab)'
		);
		expect(adapterIssueBody(typed)).not.toContain('@someone');
	});

	it('says when the website is not known', () => {
		expect(adapterIssueBody({ ...landlord, website: null })).toContain('**Website:** not known');
	});
});

function answer(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), { status });
}

describe('requestAdapter', () => {
	it('sends nothing without a token', async () => {
		const fetcher = vi.fn<typeof fetch>();
		await expect(requestAdapter(landlord, undefined, fetcher)).resolves.toEqual({ status: 'off' });
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('opens an issue that Nightjar takes when there is none for the landlord', async () => {
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(
				answer(200, [{ title: 'Landlord adapter: Other (other_ab)', html_url: 'u1' }])
			)
			.mockResolvedValueOnce(answer(201, { title: 't', html_url: 'https://github.com/i/7' }));
		await expect(requestAdapter(landlord, 'token', fetcher)).resolves.toEqual({
			status: 'opened',
			url: 'https://github.com/i/7'
		});
		const [url, init] = fetcher.mock.calls[1];
		expect(url).toBe('https://api.github.com/repos/nonameolsson/flyttapp/issues');
		expect(init?.method).toBe('POST');
		expect((init?.headers as Record<string, string>).authorization).toBe('Bearer token');
		const sent = JSON.parse(init?.body as string) as {
			labels: string[];
			assignees: string[];
			title: string;
		};
		expect(sent.labels).toEqual(['landlord-adapter', 'factory-go']);
		expect(sent.assignees).toEqual(['nonameolsson']);
		expect(sent.title).toBe(adapterIssueTitle(landlord));
	});

	it('links the earlier issue instead of opening a second one', async () => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
			answer(200, [
				{
					title: adapterIssueTitle(landlord),
					html_url: 'https://github.com/pr/3',
					pull_request: {}
				},
				{ title: adapterIssueTitle(landlord), html_url: 'https://github.com/i/2' }
			])
		);
		await expect(requestAdapter(landlord, 'token', fetcher)).resolves.toEqual({
			status: 'exists',
			url: 'https://github.com/i/2'
		});
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('reports a failure without throwing', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(answer(401, {}));
		await expect(requestAdapter(landlord, 'token', fetcher)).resolves.toEqual({
			status: 'failed'
		});
		const down = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error('offline'));
		await expect(requestAdapter(landlord, 'token', down)).resolves.toEqual({ status: 'failed' });
	});
});
