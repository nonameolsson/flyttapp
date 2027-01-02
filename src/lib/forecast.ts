/**
 * The weather for the hours of a part of the move (spec 7.19, issue #457): what of SMHI's
 * forecast is about them, the line that says it, and when the risk is clear enough to tell
 * somebody. A forecast, never advice about the move. Pure.
 */
import { addDays } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, MovePartFields, PartForecast } from '#lib/supabase/database.types.ts';

type When = Pick<MovePartFields, 'day' | 'starts_at' | 'ends_at'>;
export type WithForecast = When & { forecast?: PartForecast | null };

/** The hours of a part that has no times, and how long one takes that has only one of them. */
const DAYTIME = { from: 8, to: 20 };
const TAKES_HOURS = 4;

/** What is a clear risk, which the members are told of. */
export const CLEAR = {
	/** Percent, to the nearest ten, as it is said. */
	chance: 60,
	/** Metres a second, in gusts: a mattress is hard to hold. */
	gust: 15,
	/** Degrees where wet ground turns to ice, and how likely it must be to get wet. */
	ice: { from: -3, to: 1, chance: 20 }
};

const hourOf = (time: string) => Number(time.slice(0, 2)) + Number(time.slice(3, 5)) / 60;

/** The hours a part is on, from midnight, and never past the next one: a forecast is for a day. */
function span({ starts_at, ends_at }: When): { from: number; to: number } {
	if (starts_at && ends_at) {
		const [from, to] = [hourOf(starts_at), hourOf(ends_at)];
		return { from, to: to > from ? to : 24 };
	}
	if (starts_at) {
		const from = hourOf(starts_at);
		return { from, to: Math.min(24, from + TAKES_HOURS) };
	}
	if (ends_at) {
		const to = hourOf(ends_at);
		return { from: Math.max(0, to - TAKES_HOURS), to };
	}
	return DAYTIME;
}

export type Falls = 'rain' | 'sleet' | 'snow';
export type Weather = {
	town: string;
	/** When SMHI made the forecast. */
	madeAt: string;
	/** Degrees, the coldest and the warmest. */
	low: number;
	high: number;
	/** Percent, when it is most likely, to the nearest ten: more would promise too much. */
	chance: number;
	/** What may fall: each that there is a clear risk of, or else what is most likely. */
	falls: Falls[];
	/** It may be icy. */
	icy: boolean;
	gust: number;
};

/** How old a forecast may be: a page kept on a phone can be older than what the server gives. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Never 100: a forecast can't be sure. */
const toTens = (chance: number) => Math.min(90, Math.round(chance / 10) * 10);

const FALLS: Falls[] = ['rain', 'sleet', 'snow'];
const fallsIn = ({ frozen, temp }: PartForecast['hours'][number]): Falls => {
	if (frozen === null) return temp <= 0 ? 'snow' : 'rain';
	return frozen >= 75 ? 'snow' : frozen >= 25 ? 'sleet' : 'rain';
};

/**
 * The forecast for a part's hours, of those that are left of them. Null when there is none, when
 * it is too old, or when it has a gap or does not reach the end of the part: half a forecast would
 * look like a whole one.
 */
export function weatherOf(part: WithForecast, now = Date.now()): Weather | null {
	const { forecast } = part;
	if (!forecast || now - Date.parse(forecast.made_at) > MAX_AGE_MS) return null;
	const { from, to } = span(part);
	const during = forecast.hours.filter((one) => one.to > from && one.from < to);
	if (during.length === 0 || during.at(-1)!.to < to) return null;
	if (during.some((one, i) => i > 0 && one.from > during[i - 1].to)) return null;
	const temps = during.map(({ temp }) => temp);
	const wettest = during.reduce((most, one) => (one.chance > most.chance ? one : most));
	const chance = toTens(wettest.chance);
	const likely = during.filter((one) => toTens(one.chance) >= CLEAR.chance).map(fallsIn);
	return {
		town: forecast.town,
		madeAt: forecast.made_at,
		low: Math.round(Math.min(...temps)),
		high: Math.round(Math.max(...temps)),
		chance,
		falls: likely.length > 0 ? FALLS.filter((one) => likely.includes(one)) : [fallsIn(wettest)],
		icy:
			chance >= CLEAR.ice.chance &&
			temps.some((temp) => temp >= CLEAR.ice.from && temp <= CLEAR.ice.to),
		gust: Math.round(Math.max(...during.map((one) => one.gust)))
	};
}

export type Risk = Falls | 'wind' | 'ice';

/** What there is a clear risk of, the most likely to be felt first. */
export function risksOf({ chance, falls, gust, icy }: Weather): Risk[] {
	return [
		...(chance >= CLEAR.chance ? falls : []),
		...(gust >= CLEAR.gust ? ['wind' as const] : []),
		...(icy ? ['ice' as const] : [])
	];
}

const fallsName: Record<Falls, (args: object, options: { locale: Language }) => string> = {
	rain: m.weather_rain,
	sleet: m.weather_sleet,
	snow: m.weather_snow
};

/** What the forecast says, piece by piece, and which pieces are a clear risk. */
export function weatherPieces(
	weather: Weather,
	locale: Language
): { text: string; risky: boolean }[] {
	const options = { locale };
	const { low, high, chance, falls, gust } = weather;
	const what = new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', { type: 'disjunction' });
	// A real minus sign, which a screen reader says.
	const degrees = (value: number) => String(value).replace('-', '−');
	const risks = risksOf(weather);
	const pieces = [
		{
			text:
				low === high
					? m.weather_degrees({ low: degrees(low) }, options)
					: m.weather_degrees_between({ low: degrees(low), high: degrees(high) }, options),
			risky: false
		},
		{
			text:
				chance <= 10
					? m.weather_dry({}, options)
					: m.weather_chance(
							{ chance, what: what.format(falls.map((one) => fallsName[one]({}, options))) },
							options
						),
			risky: chance >= CLEAR.chance
		}
	];
	if (risks.includes('wind'))
		pieces.push({ text: m.weather_gusts({ gust }, options), risky: true });
	if (risks.includes('ice')) pieces.push({ text: m.weather_icy({}, options), risky: true });
	return pieces;
}

/** "2 till 5 °C, 70 % risk för regn, byar upp till 16 m/s". */
export const weatherSays = (weather: Weather, locale: Language): string =>
	weatherPieces(weather, locale)
		.map(({ text }) => text)
		.join(', ');

/** The town as a member wrote it, before a comma, to compare with. */
const plain = (town: string) => town.split(',')[0].trim().toLowerCase();

/** "kl. 08–20", for a part that says no time: what else would the line be about? */
export const weatherHours = ({ starts_at, ends_at }: When, locale: Language): string =>
	starts_at || ends_at ? '' : m.weather_daytime({}, { locale });

/** "Väder i Exempelby:", or only "Väder:" when that town stands `beside` it. */
export function weatherLabel(
	part: WithForecast,
	locale: Language,
	beside: string | null = null
): string {
	const town = part.forecast?.town ?? '';
	const hours = weatherHours(part, locale);
	const label =
		beside !== null && plain(beside) === plain(town)
			? m.weather_line_here({}, { locale })
			: m.weather_line({ town }, { locale });
	return `${[label, hours].filter(Boolean).join(' ')}:`;
}

/** When the oldest of the forecasts shown was made, "2 januari 07:00". Null when none shows. */
export function forecastMade(parts: readonly WithForecast[], locale: Language): string | null {
	const made = parts.flatMap((part) => weatherOf(part)?.madeAt ?? []);
	if (made.length === 0) return null;
	const oldest = made.reduce((first, one) => (Date.parse(one) < Date.parse(first) ? one : first));
	return new Intl.DateTimeFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
		timeZone: 'Europe/Stockholm',
		day: 'numeric',
		month: 'long',
		hour: '2-digit',
		minute: '2-digit'
	}).format(new Date(oldest));
}

/** How long before a part its weather is written to friends about. */
const TELL_DAYS = 4;

/** The parts soon that have a clear risk, for a message about them. */
export const riskyParts = <T extends WithForecast>(parts: readonly T[], today: string): T[] =>
	parts.filter((part) => {
		if (part.day < today || part.day > addDays(today, TELL_DAYS)) return false;
		const weather = weatherOf(part);
		return weather !== null && risksOf(weather).length > 0;
	});

const riskNames: Record<Risk, (args: object, options: { locale: Language }) => string> = {
	...fallsName,
	wind: m.weather_risk_wind,
	ice: m.weather_risk_ice
};
/** "halka", within a sentence. */
export const riskName = (risk: Risk, locale: Language) => riskNames[risk]({}, { locale });

/** All there is a clear risk of in some parts, each once, in the order of `risksOf()`. */
export function risksIn(parts: readonly WithForecast[]): Risk[] {
	const all = new Set(
		parts.flatMap((part) => {
			const weather = weatherOf(part);
			return weather ? risksOf(weather) : [];
		})
	);
	return (['rain', 'sleet', 'snow', 'wind', 'ice'] as const).filter((one) => all.has(one));
}
