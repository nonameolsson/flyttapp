import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database, ForecastHour } from '#lib/supabase/database.types.ts';
import { timeLimit } from './overpass.ts';
import { USER_AGENT } from './sources/types.ts';

/**
 * Asks SMHI for the weather in the towns where somebody moves within ten days (spec 7.19,
 * issue #457), once per town and run, and keeps the answer in `town_forecast`. The database
 * says which towns and how often. Only a town's own position is sent: never an address, nor
 * anything about who moves.
 */

const SERVICE = 'https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1';
/** What SMHI writes where it has no value. */
const MISSING = 9999;
/** A town that nobody has asked about for so long is forgotten. */
const KEPT_MS = 2 * 24 * 60 * 60_000;

const value = z.number().refine((one) => one !== MISSING);
const answerSchema = z.object({
	referenceTime: z.iso.datetime({ offset: true }),
	timeSeries: z.array(
		z.object({
			time: z.iso.datetime({ offset: true }),
			intervalParametersStartTime: z.iso.datetime({ offset: true }),
			data: z.record(z.string(), z.unknown())
		})
	)
});
const dataSchema = z.object({
	air_temperature: value,
	probability_of_precipitation: value,
	wind_speed_of_gust: value,
	// Below zero when nothing is expected to fall.
	precipitation_frozen_part: z.number().optional()
});

/** A town needs no closer position than about ten metres. */
export const forecastUrl = ({ lat, lng }: { lat: number; lng: number }) =>
	`${SERVICE}/geotype/point/lon/${lng.toFixed(4)}/lat/${lat.toFixed(4)}/data.json`;

/** What the app keeps of SMHI's answer. Hours that lack something are left out. */
export function readForecast(answer: unknown): { made_at: string; hours: ForecastHour[] } {
	const { referenceTime, timeSeries } = answerSchema.parse(answer);
	const hours = timeSeries.flatMap(({ time, intervalParametersStartTime, data }) => {
		const read = dataSchema.safeParse(data);
		if (!read.success) return [];
		const {
			air_temperature: temp,
			probability_of_precipitation: chance,
			wind_speed_of_gust: gust,
			precipitation_frozen_part: frozen = -1
		} = read.data;
		return [
			{
				from: intervalParametersStartTime,
				to: time,
				temp,
				chance,
				frozen: frozen >= 0 && frozen <= 100 ? frozen : null,
				gust
			}
		];
	});
	if (hours.length === 0) throw new Error('SMHI answered without any hours');
	return { made_at: referenceTime, hours };
}

export type ForecastRunResult = {
	/** Towns that SMHI was asked about. */
	asked: number;
	saved: number;
	error?: string;
};

export async function refreshForecasts(
	admin: SupabaseClient<Database>,
	{ deadline, fetcher = fetch }: { deadline: number; fetcher?: typeof fetch }
): Promise<ForecastRunResult> {
	const result: ForecastRunResult = { asked: 0, saved: 0 };
	const old = new Date(Date.now() - KEPT_MS).toISOString();
	const pruned = await admin.from('town_forecast').delete().lt('attempted_at', old);
	if (pruned.error) result.error = `Removing forecasts failed: ${pruned.error.message}`;

	const { data: towns, error } = await admin.rpc('pending_forecasts');
	if (error) throw new Error(`Loading towns for the forecast failed: ${error.message}`);
	for (const { town_id, lat, lng } of towns) {
		if (Date.now() > deadline) break;
		const now = () => new Date().toISOString();
		try {
			// Noted before asking, so that a question that fails or hangs is not repeated at once.
			const claim = await admin
				.from('town_forecast')
				.upsert({ town_id, attempted_at: now() }, { onConflict: 'town_id' });
			if (claim.error) throw new Error(`Saving a forecast failed: ${claim.error.message}`);
			result.asked += 1;
			const response = await fetcher(forecastUrl({ lat, lng }), {
				headers: { 'user-agent': USER_AGENT },
				signal: timeLimit(10_000, deadline)
			});
			if (!response.ok) throw new Error(`SMHI answered HTTP ${response.status}`);
			const saved = await admin
				.from('town_forecast')
				.update({ ...readForecast(await response.json()), fetched_at: now() })
				.eq('town_id', town_id);
			if (saved.error) throw new Error(`Saving a forecast failed: ${saved.error.message}`);
			result.saved += 1;
		} catch (err) {
			// What was there before stays, until it is a day old.
			const message = err instanceof z.ZodError ? 'SMHI answered in another form' : String(err);
			console.error('Looking up a forecast failed', message);
			result.error ??= message.slice(0, 1000);
		}
	}
	return result;
}
