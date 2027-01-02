// What a failed stage of the hourly run (issue #118) means, for Admin >
// Hämtning: which outside service it was talking to, and what kind of
// failure its error text describes, so the page can say what to do.

import type { JobStage } from '#lib/job-runs.ts';
import { m } from '#lib/paraglide/messages.js';

export type StageErrorKind =
	'key' | 'quota' | 'moved' | 'service_down' | 'network' | 'database' | 'other';

export type StageService =
	'openrouteservice' | 'resrobot' | 'overpass' | 'smhi' | 'anthropic' | 'push' | 'landlord';

export type StageError = {
	kind: StageErrorKind;
	/** The outside service the stage was talking to, if any. */
	service: StageService | null;
	/** The environment variable that holds the service's key, if it has one. */
	envVar: string | null;
};

/** Checked in order; the first match wins. */
const PATTERNS: [StageErrorKind, RegExp][] = [
	['key', /\bHTTP (401|403)\b|invalid (api )?key|api key/i],
	['quota', /\bHTTP 429\b|quota|rate limit|too many requests/i],
	['moved', /\bHTTP (404|410)\b/],
	['service_down', /\bHTTP 5\d\d\b|overloaded/i],
	[
		'network',
		/fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|timed? ?out|aborted|socket hang up|certificate/i
	],
	[
		'database',
		/\b(Loading|Saving|Counting|Pruning|Removing) [\w ]+ failed\b|permission denied|PGRST\d+|42P01|42883/
	]
];

/** The service each stage talks to when its error text does not name one. */
const STAGE_SERVICE: Record<JobStage, StageService | null> = {
	places: 'openrouteservice',
	conditions: 'anthropic',
	warning_signs: 'anthropic',
	forecasts: 'smhi',
	alerts: 'push',
	digests: 'push',
	reminders: 'push',
	listing_changes: 'push',
	queue_reminders: 'push',
	move_reminders: 'push',
	helper_answers: 'push',
	vacancy_pages: 'landlord',
	status_notices: 'push',
	prune_notifications: null,
	viewing_photos: null,
	plan_readings: 'anthropic',
	summaries: 'anthropic',
	surroundings: 'overpass'
};

const SERVICE_ENV: Record<StageService, string | null> = {
	openrouteservice: 'ORS_API_KEY',
	resrobot: 'RESROBOT_API_KEY',
	overpass: null,
	smhi: null,
	anthropic: 'ANTHROPIC_API_KEY',
	push: 'VAPID_PRIVATE_KEY',
	landlord: null
};

/** What a stage's error text says went wrong, and where. */
export function stageError(stage: JobStage, error: string): StageError {
	const kind = PATTERNS.find(([, pattern]) => pattern.test(error))?.[0] ?? 'other';
	const service: StageService | null = /OpenRouteService/i.test(error)
		? 'openrouteservice'
		: /ResRobot/i.test(error)
			? 'resrobot'
			: /Overpass/i.test(error)
				? 'overpass'
				: /anthropic|claude/i.test(error)
					? 'anthropic'
					: STAGE_SERVICE[stage];
	return { kind, service, envVar: service ? SERVICE_ENV[service] : null };
}

/** Each stage's name as the admin pages show it. */
export const stageLabel: Record<JobStage, () => string> = {
	places: m.admin_stage_places,
	conditions: m.admin_stage_conditions,
	warning_signs: m.admin_stage_warning_signs,
	forecasts: m.admin_stage_forecasts,
	alerts: m.admin_stage_alerts,
	digests: m.admin_stage_digests,
	reminders: m.admin_stage_reminders,
	listing_changes: m.admin_stage_listing_changes,
	queue_reminders: m.admin_stage_queue_reminders,
	move_reminders: m.admin_stage_move_reminders,
	helper_answers: m.admin_stage_helper_answers,
	vacancy_pages: m.admin_stage_vacancy_pages,
	status_notices: m.admin_stage_status_notices,
	prune_notifications: m.admin_stage_prune_notifications,
	viewing_photos: m.admin_stage_viewing_photos,
	plan_readings: m.admin_stage_plan_readings,
	summaries: m.admin_stage_summaries,
	surroundings: m.admin_stage_surroundings
};

const serviceName: Record<StageService, () => string> = {
	openrouteservice: m.admin_service_openrouteservice,
	resrobot: m.admin_service_resrobot,
	overpass: m.admin_service_overpass,
	smhi: m.admin_service_smhi,
	anthropic: m.admin_service_anthropic,
	push: m.admin_service_push,
	landlord: m.admin_service_landlord
};

/** A failed stage's explanation: a short title and what to do. */
export function stageErrorText(stage: JobStage, error: string): { title: string; fix: string } {
	const { kind, service: id, envVar } = stageError(stage, error);
	const service = id ? serviceName[id]() : m.admin_service_none();
	switch (kind) {
		case 'key':
			return {
				title: m.admin_stage_err_key_title(),
				fix: envVar
					? m.admin_stage_err_key_fix({ service, env: envVar })
					: m.admin_stage_err_key_fix_no_env({ service })
			};
		case 'quota':
			return {
				title: m.admin_stage_err_quota_title(),
				fix: m.admin_stage_err_quota_fix({ service })
			};
		case 'moved':
			return {
				title: m.admin_stage_err_moved_title(),
				fix: m.admin_stage_err_moved_fix({ service })
			};
		case 'service_down':
			return {
				title: m.admin_stage_err_service_down_title(),
				fix: m.admin_stage_err_service_down_fix({ service })
			};
		case 'network':
			return {
				title: m.admin_stage_err_network_title(),
				fix: m.admin_stage_err_network_fix({ service })
			};
		case 'database':
			return { title: m.admin_stage_err_database_title(), fix: m.admin_stage_err_database_fix() };
		default:
			return { title: m.admin_err_other_title(), fix: m.admin_err_other_fix() };
	}
}
