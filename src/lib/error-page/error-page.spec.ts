import { describe, expect, it } from 'vitest';
import { errorPage } from './error-page.ts';

describe('errorPage', () => {
	it('says a page does not exist, without a retry', () => {
		expect(errorPage(404, '/nowhere')).toEqual({ kind: 'not_found', retry: false });
	});

	it('treats pages a user may not see as not found', () => {
		expect(errorPage(403, '/admin').kind).toBe('not_found');
		expect(errorPage(401, '/admin').kind).toBe('not_found');
	});

	it('names a missing listing', () => {
		expect(errorPage(404, '/listings/abc').kind).toBe('listing_not_found');
		expect(errorPage(404, '/listings/abc/').kind).toBe('listing_not_found');
		expect(errorPage(404, '/listings/abc/viewing.ics').kind).toBe('not_found');
	});

	it('offers a retry when something failed', () => {
		expect(errorPage(500, '/')).toEqual({ kind: 'failed', retry: true });
		expect(errorPage(503, '/finances')).toEqual({ kind: 'failed', retry: true });
	});

	it('says when the device is offline', () => {
		expect(errorPage(500, '/', false)).toEqual({ kind: 'offline', retry: true });
		// A missing page is still missing, whatever the connection.
		expect(errorPage(404, '/nowhere', false).kind).toBe('not_found');
	});
});
