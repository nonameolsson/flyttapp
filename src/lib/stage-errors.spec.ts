import { describe, expect, it } from 'vitest';
import { stageError } from './stage-errors.ts';

describe('stageError', () => {
	it('reads a rejected OpenRouteService key', () => {
		expect(
			stageError(
				'places',
				'travelTimes: OpenRouteService answered HTTP 403 {"error":"Access denied"}'
			)
		).toEqual({ kind: 'key', service: 'openrouteservice', envVar: 'ORS_API_KEY' });
	});

	it('names ResRobot and its key', () => {
		expect(stageError('places', 'transit: ResRobot answered HTTP 403 API_AUTH')).toEqual({
			kind: 'key',
			service: 'resrobot',
			envVar: 'RESROBOT_API_KEY'
		});
		expect(
			stageError('places', 'transit: ResRobot answered HTTP 400 API_QUOTA quota exceeded').kind
		).toBe('quota');
	});

	it('names Overpass for default places, which has no key', () => {
		expect(stageError('places', 'defaultPlaces: Overpass answered HTTP 504')).toEqual({
			kind: 'service_down',
			service: 'overpass',
			envVar: null
		});
	});

	it.each([
		['travelTimes: OpenRouteService answered HTTP 429 Quota exceeded', 'quota'],
		['travelTimes: OpenRouteService answered HTTP 410 Deprecated', 'moved'],
		['travelTimes: fetch failed', 'network'],
		['travelTimes: Loading pending travel times failed: permission denied', 'database'],
		['something odd', 'other']
	])('%s is %s', (error, kind) => {
		expect(stageError('places', error).kind).toBe(kind);
	});

	it('falls back to the stage’s own service', () => {
		expect(stageError('summaries', '40 failed: HTTP 401 invalid x-api-key (40)')).toEqual({
			kind: 'key',
			service: 'anthropic',
			envVar: 'ANTHROPIC_API_KEY'
		});
		expect(stageError('prune_notifications', 'Pruning notifications failed: x').service).toBe(null);
	});
});
