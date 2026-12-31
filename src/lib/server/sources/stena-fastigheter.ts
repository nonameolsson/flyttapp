import type { Json } from '#lib/supabase/database.types.ts';
import { sharedAnswer } from './shared-answer.ts';
import { plainText } from './stangastaden.ts';
import {
	SourceBusy,
	USER_AGENT,
	isoDate,
	municipalityKey,
	num,
	str,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * Stena Fastigheter (spec 5, issue #295), a private landlord. Most of its homes
 * are let through housing agencies and HomeQ, which this adapter does not read.
 * The homes it advertises on its own "Mina sidor" go to whoever applies first.
 *
 * Reads the JSON that "Ledigt att hyra" on minasidor.stenafastigheter.se loads,
 * without a login: 25 homes a page (the server gives no more), so two requests
 * a run for the 35 homes there were on 2026-12-24. The answer is shared by all
 * the areas in a run.
 *
 * Checked 2026-12-24: robots.txt on www.stenafastigheter.se allows everything,
 * minasidor has none, and neither publishes terms for using the site. The
 * integrity policy is about tenants' and applicants' data only.
 *
 * The photos are left out: their addresses are signed and stop working within
 * an hour. The list has no positions and no last day to apply.
 */

const NAME = 'stena_fastigheter';
const SITE_URL = 'https://minasidor.stenafastigheter.se';
const LIST_URL = `${SITE_URL}/pigello/Markets/listings-anonymous`;
const PAGE_SIZE = 25;
/** Far more than Stena has had; a longer list means that something changed. */
const MAX_PAGES = 10;

/** One home as the list describes it (the fields the adapter reads). */
export type StenaHome = {
	id: string;
	moveInDate?: string | null;
	monthlyRent?: number | null;
	queueType?: string | null;
	isEarlierMoveInDatePossible?: boolean | null;
	shortTermContract?: boolean | null;
	moveOutDate?: string | null;
	requirementProfile?: { audience?: string | null } | null;
	region?: { name?: string | null } | null;
	community?: { name?: string | null } | null;
	apartmentListingQueuePublication?: { publishAt?: string | null }[] | null;
	responsibleOrganizationUser?: unknown;
	marketApartment?: {
		listingDescription?: string | null;
		balcony?: string | null;
		balconyOrientation?: string | null;
		hasPrivatePatio?: boolean | null;
		hasElevator?: boolean | null;
		marketApartmentMedia?: unknown;
		space?: {
			landlordCustomId?: string | null;
			apartmentId?: string | null;
			usableArea?: number | null;
			roomCount?: number | null;
			firstFloor?: number | null;
			categoryDisplay?: string | null;
			building?: unknown;
			address?: {
				street?: string | null;
				streetNumber?: string | null;
				postalCode?: string | null;
				city?: string | null;
			} | null;
		} | null;
	} | null;
};

type StenaPage = {
	meta?: { pageAmount?: number; totalAmount?: number } | null;
	data?: unknown;
};

/**
 * The municipality of each place where Stena says it has homes, by the names
 * its list uses: a region or neighbourhood of Stena's own, or a postal town.
 * The list never names the municipality as such.
 */
const PLACES: Record<string, readonly string[]> = {
	Göteborg: ['Askim', 'Hisings Backa', 'Hisings Kärra', 'Västra Frölunda'],
	Haninge: ['Handen', 'Vega'],
	Järfälla: ['Jakobsberg'],
	Kungsbacka: [],
	Landskrona: ['Pilängen', 'Sandvången'],
	Lomma: ['Bjärred'],
	Lund: [],
	Malmö: ['Limhamn'],
	Mölndal: [],
	Nacka: ['Fisksätra', 'Saltsjöbaden', 'Sickla'],
	Sigtuna: ['Märsta'],
	Solna: ['Bergshamra'],
	Stockholm: [
		'Bandhagen',
		'Bredäng',
		'Bromma',
		'Enskede',
		'Enskededalen',
		'Farsta',
		'Hägersten',
		'Johanneshov',
		'Skärholmen',
		'Skarpnäck',
		'Sköndal',
		'Sätra',
		'Vårberg',
		'Ängby Park'
	],
	'Upplands Väsby': ['Ekebo'],
	Uppsala: [],
	Värmdö: ['Gustavsberg']
};

const MUNICIPALITY_OF = new Map(
	Object.entries(PLACES).flatMap(([municipality, places]) =>
		[municipality, ...places].map((place) => [place.toLowerCase(), municipality] as const)
	)
);

/** The home's municipality, from its region, neighbourhood or postal town; null when none is known. */
export function stenaMunicipality(home: StenaHome): string | null {
	const names = [
		home.region?.name,
		home.community?.name,
		home.marketApartment?.space?.address?.city
	];
	for (const name of names) {
		const municipality = MUNICIPALITY_OF.get(str(name)?.toLowerCase() ?? '');
		if (municipality) return municipality;
	}
	return null;
}

/** Whether anyone may rent it: the list says so for each home. */
function forEveryone(home: StenaHome): boolean {
	const audience = str(home.requirementProfile?.audience);
	return audience === null || audience === 'EVERYONE';
}

const FACING: Record<string, string> = {
	NORTH: 'norr',
	EAST: 'öster',
	SOUTH: 'söder',
	WEST: 'väster'
};

/** Left out of the saved record: photos and logos, whose signed addresses stop working, and staff. */
const NOT_SAVED = ['responsibleOrganizationUser', 'marketApartmentMedia', 'building'];

function rawOf(home: StenaHome): Json {
	return JSON.parse(
		JSON.stringify(home, (key, value: unknown) => (NOT_SAVED.includes(key) ? undefined : value))
	) as Json;
}

/** Maps one home into the common listing model. */
export function mapStenaHome(home: StenaHome): NormalizedListing {
	const apartment = home.marketApartment ?? {};
	const space = apartment.space ?? {};
	const address = space.address ?? {};
	const street = [str(address.street), str(address.streetNumber)].filter(Boolean).join(' ');
	const place = [str(address.postalCode), str(address.city)].filter(Boolean).join(' ');
	const neighbourhood = str(home.community?.name);
	const floor = num(space.firstFloor);
	const number = str(space.apartmentId);
	// A French balcony is only a railing.
	const balcony = apartment.balcony === 'REGULAR' || apartment.balcony === 'GLASS';
	const facing = FACING[apartment.balconyOrientation ?? ''];
	const rent = num(home.monthlyRent);

	const facts = [
		neighbourhood ? `Område: ${neighbourhood}` : null,
		number ? `Lägenhetsnummer: ${number}` : null,
		floor === null ? null : `Våning: ${floor}`,
		typeof apartment.hasElevator === 'boolean'
			? `Hiss: ${apartment.hasElevator ? 'ja' : 'nej'}`
			: null,
		apartment.balcony === 'GLASS' ? 'Inglasad balkong' : null,
		balcony && facing ? `Balkong mot ${facing}` : null,
		home.isEarlierMoveInDatePossible ? 'Tidigare inflyttning är möjlig.' : null
	];
	const description = [
		home.queueType === 'FIRST_COME_FIRST_SERVED'
			? 'Först till kvarn: ansök på Stena Fastigheters Mina sidor.'
			: null,
		plainText(apartment.listingDescription ?? '') || null,
		facts.filter(Boolean).join('\n') || null
	]
		.filter(Boolean)
		.join('\n\n');

	// The page opens the home named in `url`.
	const path = ['/objekt', home.id, str(space.landlordCustomId)].filter(Boolean).join('/');

	return {
		external_id: home.id,
		url: `${SITE_URL}/privat/ledigt-att-hyra?url=${encodeURI(path)}`,
		posted_at: isoDate(home.apartmentListingQueuePublication?.[0]?.publishAt),
		title: [str(space.categoryDisplay), street].filter(Boolean).join(', ') || null,
		description: description || null,
		address: street ? [street, place].filter(Boolean).join(', ') : null,
		area: str(address.city),
		lat: null,
		lng: null,
		type: 'apartment',
		rooms: num(space.roomCount),
		size_m2: num(space.usableArea),
		rent_sek: rent === null ? null : Math.round(rent),
		utilities_sek: null,
		balcony: balcony || null,
		garden: apartment.hasPrivatePatio === true || null,
		build_year: null,
		renovation_year: null,
		available_from: isoDate(home.moveInDate),
		available_to: isoDate(home.moveOutDate),
		closes_at: null,
		contract_type: 'first_hand',
		furnished: null,
		images: [],
		raw: rawOf(home)
	};
}

async function readPage(page: number, fetcher: typeof fetch) {
	const response = await fetcher(`${LIST_URL}?page=${page}&pageSize=${PAGE_SIZE}`, {
		headers: { accept: 'application/json', 'user-agent': USER_AGENT }
	});
	if (response.status === 429) {
		throw new SourceBusy('Stena Fastigheter asked to slow down (HTTP 429)');
	}
	if (!response.ok) throw new Error(`Stena Fastigheter answered HTTP ${response.status}`);
	const { meta, data } = (await response.json()) as StenaPage;
	const pages = num(meta?.pageAmount);
	const total = num(meta?.totalAmount);
	if (!Array.isArray(data) || pages === null || total === null) {
		throw new Error('Stena Fastigheter: unexpected response');
	}
	return { homes: data as StenaHome[], pages, total };
}

export function createStenaFastigheter(now?: () => number): SourceAdapter {
	const readAll = sharedAnswer(async (fetcher): Promise<StenaHome[]> => {
		const first = await readPage(0, fetcher);
		if (first.pages > MAX_PAGES) {
			throw new Error(`Stena Fastigheter: ${first.pages} pages, more than expected`);
		}
		const homes = new Map<string, StenaHome>();
		const keep = (page: StenaHome[]) => {
			for (const home of page) if (str(home?.id)) homes.set(home.id, home);
		};
		keep(first.homes);
		let total = first.total;
		for (let page = 1; page < first.pages; page++) {
			const next = await readPage(page, fetcher);
			keep(next.homes);
			total = next.total;
		}
		// A home missing from the list is marked as gone, so an incomplete one is
		// not used: the next hour's run reads it again.
		if (homes.size < total) {
			throw new Error(`Stena Fastigheter: read ${homes.size} of ${total} homes`);
		}

		const all = [...homes.values()];
		const unplaced = all.filter((home) => stenaMunicipality(home) === null);
		if (unplaced.length > 0) {
			const names = new Set(unplaced.map((home) => home.region?.name ?? 'no region'));
			console.error('Stena Fastigheter: homes in unknown places left out', [...names].join(', '));
		}
		return all;
	}, now);

	return {
		name: NAME,
		keyFor: municipalityKey(NAME),
		async fetchListings(key, fetcher) {
			return (await readAll(fetcher))
				.filter((home) => stenaMunicipality(home)?.toLowerCase() === key && forEveryone(home))
				.map(mapStenaHome);
		}
	};
}

export const stenaFastigheter = createStenaFastigheter();
