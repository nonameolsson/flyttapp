import { error, fail } from '@sveltejs/kit';
import { parseBringForm } from '#lib/bring.ts';
import { formText } from '#lib/form.ts';
import { parseAnswerForm } from '#lib/invite.ts';
import { COPY_HEADER } from '#lib/helpers/copy.ts';
import { todayIn } from '#lib/queues.ts';
import {
	guestOf,
	rememberGuest,
	rememberHelperLink,
	senderOf,
	sharedHelperPage
} from '#lib/server/helper-link.ts';
import { tellOfLateFriend } from '#lib/server/late-notices.ts';
import { sentPhotos } from '#lib/server/move-photos.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { isLinkPreview } from '#lib/shortlist.ts';
import type { Actions, PageServerLoad } from './$types';

/** What friends help with and where things go (spec 7.19). No sign-in; the token is the key. */
export const load: PageServerLoad = async (event) => {
	const { cookies, isDataRequest, locals, params, request, setHeaders, url } = event;
	setHeaders({
		...SHARED_HEADERS,
		// Not "no-referrer": a form on the page would then be sent without saying where from,
		// and be refused. Other sites still get nothing.
		'referrer-policy': 'same-origin'
	});

	const seen =
		// The page asking again after an answer.
		!isDataRequest &&
		!request.headers.has(COPY_HEADER) &&
		!isLinkPreview(request.headers.get('user-agent') ?? '');
	const link = await sharedHelperPage(event, params.token, seen);
	if (link === undefined) error(500, 'The page could not be loaded');
	// A member's label opens the box itself.
	if (link && !locals.user) rememberHelperLink(cookies, params.token);
	// Row-level security: only the household's own members find the link.
	const own =
		link && locals.user
			? await locals.supabase
					.from('helper_link')
					.select('id')
					.eq('token', params.token)
					.maybeSingle()
			: null;
	const sender = senderOf(cookies);
	return {
		link,
		/** A member looking at their own invite, which they do not answer. */
		own: Boolean(link?.invite && own?.data),
		/** A member, whose own photos are added in the app. */
		member: Boolean(own?.data),
		/** The photos this browser has sent, which can be removed also when the link has ended. */
		sent: sender ? await sentPhotos(params.token, sender) : [],
		today: todayIn('Europe/Stockholm'),
		/** When this was so: the page can be opened again without reception. */
		at: new Date().toISOString(),
		/** A member has the boxes' own page. */
		keep: !locals.user,
		// A link preview shows the app's own icon.
		preview: new URL('/icons/icon-512.png', url.origin).href
	};
};

/** The database's refusals, as the page words them. */
const REFUSED = {
	parts_changed: 'changed',
	invite_closed: 'closed',
	invite_own: 'closed',
	invite_full: 'full',
	invite_busy: 'busy',
	invalid_stay: 'stay'
} as const;
const JOB_REFUSED = {
	job_full: 'full',
	job_gone: 'gone',
	invite_closed: 'closed',
	invite_busy: 'busy'
} as const;
const BRING_REFUSED = {
	item_taken: 'taken',
	not_coming: 'gone',
	invite_closed: 'closed',
	invite_busy: 'busy'
} as const;

const LATE_REFUSED = { not_coming: 'gone', invite_busy: 'busy' } as const;

export const actions: Actions = {
	/** A friend answers, or changes their answer from the same browser. */
	answer: async ({ cookies, locals, params, request }) => {
		const form = await request.formData();
		const { values, error: wrong } = parseAnswerForm(form);
		if (wrong) return fail(400, { problem: wrong, values });
		const guest = guestOf(cookies) ?? crypto.randomUUID();
		const { error: refused } = await locals.supabase.rpc('answer_move_invite', {
			p_token: params.token,
			p_guest: guest,
			p_name: values.name,
			p_parts: values.parts,
			p_declined: values.declined,
			p_note: values.note || null,
			p_named: form.get('named') === 'yes',
			p_stays: values.stays
		});
		if (refused) {
			const known = REFUSED[refused.message as keyof typeof REFUSED];
			if (!known) console.error('Saving a friend’s answer failed', refused.code);
			return fail(known ? 400 : 500, { problem: known ?? ('failed' as const), values });
		}
		rememberGuest(cookies, guest);
		return { answered: true };
	},

	/** A friend takes a job in a part they come to, or gives it back. */
	job: async ({ cookies, locals, params, request }) => {
		const form = await request.formData();
		const guest = guestOf(cookies);
		const job = formText(form, 'job');
		if (!guest || !job) return fail(400, { jobProblem: 'gone' as const });
		const { error: refused } = await locals.supabase.rpc('take_move_job', {
			p_token: params.token,
			p_guest: guest,
			p_job_id: job,
			p_take: form.get('take') === 'yes'
		});
		if (refused) {
			const known = JOB_REFUSED[refused.message as keyof typeof JOB_REFUSED];
			if (!known) console.error('Taking a job failed', refused.code);
			return fail(known ? 400 : 500, { jobProblem: known ?? ('failed' as const) });
		}
		return { answered: true };
	},

	/** A friend is late for a part today, or in time after all. */
	late: async ({ cookies, locals, params, request, url }) => {
		const form = await request.formData();
		const guest = guestOf(cookies);
		const part = formText(form, 'part');
		if (!guest || !part) return fail(400, { lateProblem: 'gone' as const });
		const minutes = Number(form.get('minutes')) || null;
		const { error: refused } = await locals.supabase.rpc('say_move_late', {
			p_token: params.token,
			p_guest: guest,
			p_part_id: part,
			p_minutes: minutes
		});
		if (refused) {
			const known = LATE_REFUSED[refused.message as keyof typeof LATE_REFUSED];
			if (!known) console.error('Saving that a friend is late failed', refused.code);
			return fail(known ? 400 : 500, { lateProblem: known ?? ('failed' as const) });
		}
		tellOfLateFriend(url.origin);
		return { answered: true };
	},

	/** What a friend who comes brings and wants to eat. */
	bring: async ({ cookies, locals, params, request }) => {
		const { values, error: wrong } = parseBringForm(await request.formData());
		if (wrong) return fail(400, { bringProblem: wrong });
		const guest = guestOf(cookies);
		if (!guest) return fail(400, { bringProblem: 'gone' as const });
		const { error: refused } = await locals.supabase.rpc('save_move_brings', {
			p_token: params.token,
			p_guest: guest,
			p_things: values.things,
			p_own: values.own || null,
			// Left empty is an answer too: no food.
			p_food: values.food,
			p_take: values.take,
			p_leave: values.leave
		});
		if (refused) {
			const known = BRING_REFUSED[refused.message as keyof typeof BRING_REFUSED];
			if (!known) console.error('Saving what a friend brings failed', refused.code);
			return fail(known ? 400 : 500, { bringProblem: known ?? ('failed' as const) });
		}
		return { answered: true };
	},

	/** Whether the others with the link see this friend's name. */
	named: async ({ cookies, locals, params, request }) => {
		const guest = guestOf(cookies);
		if (!guest) return fail(400, { notNamed: true });
		const { error: refused } = await locals.supabase.rpc('name_move_helper', {
			p_token: params.token,
			p_guest: guest,
			p_named: (await request.formData()).get('named') === 'yes'
		});
		if (refused) {
			if (refused.message !== 'invite_closed')
				console.error('Showing a friend’s name failed', refused.code);
			return fail(400, { notNamed: true });
		}
		return { answered: true };
	}
};
