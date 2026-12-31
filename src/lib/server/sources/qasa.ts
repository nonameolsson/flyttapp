import type { ListingType } from '#lib/supabase/database.types.ts';
import {
	detectBuildYear,
	detectRenovationYear,
	mentionsBalcony,
	mentionsGarden
} from '#lib/listings/text.ts';
import {
	USER_AGENT,
	isoDate,
	num,
	str,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * Qasa (spec 5): private and company rentals, including those that moved from
 * Blocket. Reads the same public GraphQL search that qasa.com's own search page
 * uses, for the area only, with no filters (qasa.com/robots.txt allows the
 * plain area search). One request per 50 listings, once an hour.
 */

const ENDPOINT = 'https://api.qasa.com/graphql';
const PAGE_SIZE = 50;
const MAX_PAGES = 10;

const QUERY = `query HomeSearch($order: HomeIndexSearchOrderInput, $offset: Int, $limit: Int, $params: HomeSearchParamsInput) {
  homeIndexSearch(order: $order, params: $params) {
    documents(offset: $offset, limit: $limit) {
      hasNextPage
      totalCount
      nodes {
        id
        title
        description
        homeType
        shared
        firstHand
        furnished
        roomCount
        squareMeters
        rent
        monthlyCost
        currency
        startDate
        endDate
        publishedAt
        displayStreetNumber
        location { locality streetNumber route point { lat lon } }
        uploads { order type url }
      }
    }
  }
}`;

export type QasaNode = {
	id: string;
	title: string | null;
	description: string | null;
	homeType: string | null;
	shared: boolean | null;
	firstHand: boolean | null;
	furnished: boolean | null;
	roomCount: number | null;
	squareMeters: number | null;
	rent: number | null;
	monthlyCost: number | null;
	currency: string | null;
	startDate: string | null;
	endDate: string | null;
	publishedAt: string | null;
	displayStreetNumber: boolean | null;
	location: {
		locality: string | null;
		streetNumber: string | null;
		route: string | null;
		point: { lat: number; lon: number } | null;
	} | null;
	uploads: { order: number | null; type: string | null; url: string | null }[] | null;
};

type QasaResponse = {
	data?: {
		homeIndexSearch?: {
			documents?: { hasNextPage: boolean; totalCount: number; nodes: QasaNode[] };
		};
	};
	errors?: { message: string }[];
};

function listingType(node: QasaNode): ListingType {
	if (node.shared) return 'room';
	switch (node.homeType) {
		case 'apartment':
		case 'loft':
		case 'duplex':
			return 'apartment';
		case 'house':
		case 'terrace_house':
		case 'cottage':
			return 'house';
		case 'room':
		case 'corridor':
			return 'room';
		default:
			return 'other';
	}
}

/** Maps one Qasa search result into the common listing model. */
export function mapQasaNode(node: QasaNode): NormalizedListing {
	const description = str(node.description);
	const route = str(node.location?.route);
	const number = node.displayStreetNumber ? str(node.location?.streetNumber) : null;
	const point = node.location?.point;
	const uploads = (type: string) =>
		(node.uploads ?? [])
			.filter((upload) => upload.type === type && upload.url?.startsWith('https://'))
			.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
			.map((upload) => upload.url!);

	return {
		external_id: String(node.id),
		url: `https://qasa.com/se/sv/home/${encodeURIComponent(String(node.id))}`,
		posted_at: str(node.publishedAt),
		title: str(node.title),
		description,
		address: route ? (number ? `${route} ${number}` : route) : null,
		area: str(node.location?.locality),
		lat: num(point?.lat),
		lng: num(point?.lon),
		type: listingType(node),
		rooms: num(node.roomCount),
		size_m2: num(node.squareMeters),
		// What the tenant pays each month, Qasa's service fee included.
		rent_sek: node.currency === 'SEK' || !node.currency ? num(node.monthlyCost ?? node.rent) : null,
		utilities_sek: null,
		balcony: mentionsBalcony(description),
		garden: mentionsGarden(description),
		build_year: detectBuildYear(description),
		renovation_year: detectRenovationYear(description),
		available_from: isoDate(node.startDate),
		available_to: isoDate(node.endDate),
		closes_at: null,
		contract_type: node.firstHand ? 'first_hand' : 'second_hand',
		furnished: node.furnished ?? null,
		images: uploads('home_picture').slice(0, 20),
		// A picture or a PDF; nearly only first-hand homes have one.
		raw: { ...node, description: null, floorPlans: uploads('home_layout_picture') }
	};
}

export const qasa: SourceAdapter = {
	name: 'qasa',
	keyFor: (area) => area.qasaArea,
	async fetchListings(areaIdentifier, fetcher) {
		const listings: NormalizedListing[] = [];
		for (let page = 0; page < MAX_PAGES; page++) {
			const response = await fetcher(ENDPOINT, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					accept: 'application/json',
					'user-agent': USER_AGENT
				},
				body: JSON.stringify({
					operationName: 'HomeSearch',
					query: QUERY,
					variables: {
						limit: PAGE_SIZE,
						offset: page * PAGE_SIZE,
						order: { direction: 'descending', orderBy: 'published_or_bumped_at' },
						params: {
							currency: 'SEK',
							areaIdentifier: [areaIdentifier],
							markets: ['sweden']
						}
					}
				})
			});
			if (!response.ok) throw new Error(`Qasa answered HTTP ${response.status}`);

			const body = (await response.json()) as QasaResponse;
			if (body.errors?.length) throw new Error(`Qasa: ${body.errors[0].message}`);
			const documents = body.data?.homeIndexSearch?.documents;
			if (!documents) throw new Error('Qasa: unexpected response');

			listings.push(...documents.nodes.map(mapQasaNode));
			if (!documents.hasNextPage) return listings;
		}
		return listings;
	}
};
