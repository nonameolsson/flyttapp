import { error, fail } from '@sveltejs/kit';
import {
	LINK_DAYS,
	parseIntroForm,
	parseLinkDays,
	parseSummaryOptions,
	presetOptions,
	summaryGaps,
	summaryQuery,
	withGuarantor,
	type SummaryOptions,
	type SummaryPreset
} from '#lib/finance/finance.ts';
import { buildSummary, photoSrc } from '#lib/finance/summary.ts';
import { formText } from '#lib/form.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { MAX_MEMBER_PHOTO_BYTES } from '#lib/finance/photo.ts';
import {
	addTemplate,
	loadTemplates,
	removeTemplate,
	saveTemplate
} from '#lib/server/message-templates.ts';
import type { FinanceProfileRow, FormFields, SummaryField } from '#lib/supabase/database.types.ts';
import { readJpeg } from '#lib/server/photo-upload.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	// The layout keeps the locale equal to the user's language, so there is no
	// need to await parent() (which would hold these queries back).
	// The household's saved defaults decide a first visit's options.
	const household = await locals.supabase
		.from('household')
		.select('summary_fields, summary_language, has_guarantor')
		.maybeSingle();
	if (household.error) console.error('Summary defaults failed', household.error.message);
	const hasGuarantor = household.data?.has_guarantor ?? false;
	const saved = household.data?.summary_fields ?? null;
	const preset: SummaryPreset = {
		summary_fields: saved && withGuarantor(saved, hasGuarantor),
		summary_language: household.data?.summary_language ?? null
	};
	const chosen = parseSummaryOptions(url.searchParams, getLocale(), preset);
	const options = { ...chosen, fields: withGuarantor(chosen.fields, hasGuarantor) };

	const [preview, links, views, templates, members, finances, photos] = await Promise.all([
		locals.supabase.rpc('preview_summary', { p_fields: options.fields, p_rent: options.rent }),
		locals.supabase
			.from('share_link')
			.select('id, token, label, fields, rent_sek, language, created_at, expires_at, revoked_at')
			.order('created_at', { ascending: false }),
		locals.supabase
			.from('share_link_view')
			.select('share_link_id, viewed_at')
			.order('viewed_at', { ascending: false }),
		loadTemplates(locals.supabase),
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		locals.supabase
			.from('finance_profile')
			.select(
				'user_id, employer, employment_type, employment_start, monthly_income, savings, current_housing, reference_info, pets, smoking'
			),
		locals.supabase.from('member_photo').select('user_id, photo, of_both, in_use')
	]);
	if (preview.error || !preview.data) {
		console.error('Summary preview failed', preview.error?.message);
		error(500, 'The summary could not be loaded');
	}
	if (links.error || views.error) error(500, 'Share links could not be loaded');
	if (templates.error) {
		console.error('Loading message templates failed', templates.error.message);
		error(500, 'Templates could not be loaded');
	}

	// Only says what is missing: without them the summary still works.
	if (members.error) console.error('Loading the members failed', members.error.message);
	if (photos.error) console.error('Loading the photos failed', photos.error.message);
	if (finances.error) console.error('Loading the finances failed', finances.error.message);

	// Views per link: how many, and the latest.
	const viewsByLink = new Map<string, { count: number; last: string }>();
	for (const view of views.data) {
		const entry = viewsByLink.get(view.share_link_id);
		if (entry) entry.count++;
		else viewsByLink.set(view.share_link_id, { count: 1, last: view.viewed_at });
	}

	return {
		options,
		query: summaryQuery(options),
		doc: buildSummary(preview.data, { locale: options.language }),
		/** The choices are the ones a listing's PDF uses: the saved default, or the built-in one. */
		inUse: isInUse(preset, options),
		templates: templates.data,
		/** The photos for landlords; null when they could not be read, so they are not offered. */
		photos: members.error || photos.error ? null : photoChoices(members.data, photos.data),
		/** What the chosen groups lack, and where to fill it in. */
		missing: {
			finances:
				members.error || finances.error
					? []
					: missingFinances(members.data, finances.data, options.fields),
			intro: options.fields.includes('intro') && !preview.data.introduction,
			contact:
				options.fields.includes('contact') &&
				!preview.data.members.some((member) => member.phone || member.email),
			moveIn: options.fields.includes('move_in') && !preview.data.move_in,
			documents:
				options.fields.includes('documents') &&
				!preview.data.members.some((member) => member.documents?.length)
		},
		links: links.data.map((link) => ({
			...link,
			url: new URL(`/s/${link.token}`, url.origin).href,
			views: viewsByLink.get(link.id) ?? { count: 0, last: null }
		})),
		linkDays: LINK_DAYS
	};
};

/** Whether the options are what a listing's one-tap PDF uses (the rent aside). */
function isInUse(preset: SummaryPreset, options: SummaryOptions): boolean {
	// Read as the page reads it, so a saved default with a group since renamed still counts.
	const used = presetOptions(preset, getLocale());
	return (
		used.language === options.language &&
		used.fields.length === options.fields.length &&
		options.fields.every((field) => used.fields.includes(field))
	);
}

/** Each member's own photo, and the one of both. */
function photoChoices(
	members: { id: string; email: string; display_name: string | null }[],
	photos: { user_id: string; photo: string; of_both: boolean; in_use: boolean }[]
) {
	const both = photos.find((row) => row.of_both);
	return {
		own: members.map((member) => {
			const row = photos.find((entry) => !entry.of_both && entry.user_id === member.id);
			return {
				id: member.id,
				name: member.display_name || member.email,
				src: row ? photoSrc(row.photo) : null
			};
		}),
		both: both ? { src: photoSrc(both.photo), inUse: both.in_use } : null
	};
}

type Finances = Omit<
	FinanceProfileRow,
	'household_id' | 'updated_at' | 'updated_by' | 'position' | keyof FormFields
>;

/** Each member's gaps in the chosen groups, with the first field to fill in on Om er. */
function missingFinances(
	members: { id: string; email: string; display_name: string | null }[],
	finances: Finances[],
	fields: readonly SummaryField[]
) {
	return members.flatMap((member) =>
		summaryGaps(
			finances.find((entry) => entry.user_id === member.id),
			fields
		).map(({ gap, field }) => ({
			gap,
			name: member.display_name || member.email,
			target: `f-${field}-${member.id}`
		}))
	);
}

export const actions: Actions = {
	/** The household's short introduction for landlords. */
	intro: async ({ request, locals }) => {
		const form = await request.formData();
		const introValue = formText(form, 'summary_intro');
		const parsed = parseIntroForm(form);
		if (!parsed.ok) return fail(400, { introProblem: parsed.problem, introValue });
		const { data: profile } = await locals.supabase
			.from('profile')
			.select('household_id')
			.eq('id', locals.user!.id)
			.single();
		const { error: saveError } = await locals.supabase
			.from('household')
			.update({ summary_intro: parsed.value })
			.eq('id', profile?.household_id ?? '');
		if (saveError) {
			console.error('Saving the introduction failed', saveError.code, saveError.message);
			return fail(500, { introProblem: 'failed' as const, introValue });
		}
		return { introSaved: true };
	},

	/**
	 * A photo for landlords, already made small in the browser (spec 7.5): a
	 * member's own, or the one of both. The kind just added is the one they see.
	 */
	photo: async ({ request, locals }) => {
		const form = await request.formData();
		const of = formText(form, 'member');
		const of_both = of === 'both';
		const file = await readJpeg(form.get('photo'), MAX_MEMBER_PHOTO_BYTES);
		const photo = Buffer.from(file).toString('base64');
		const table = () => locals.supabase.from('member_photo');

		// Update first; insert when there is none yet. (An upsert would also try
		// to update user_id, which members may not change.)
		const { data: updated, error: updateError } = of_both
			? await table().update({ photo, in_use: true }).eq('of_both', true).select('user_id')
			: await table().update({ photo }).eq('user_id', of).eq('of_both', false).select('user_id');
		let saveError = updateError;
		if (!saveError && (updated ?? []).length === 0) {
			({ error: saveError } = await table().insert({
				user_id: of_both ? locals.user!.id : of,
				photo,
				of_both
			}));
		}
		if (!saveError && !of_both) {
			({ error: saveError } = await table().update({ in_use: false }).eq('of_both', true));
		}
		if (saveError) {
			console.error('Saving a member photo failed', saveError.code, saveError.message);
			return fail(500, { photoProblem: of });
		}
		return { photoSaved: of };
	},

	/** Which photos landlords see: the one of both, or each member's own. */
	photoKind: async ({ request, locals }) => {
		const in_use = formText(await request.formData(), 'kind') === 'both';
		const { data, error: saveError } = await locals.supabase
			.from('member_photo')
			.update({ in_use })
			.eq('of_both', true)
			.select('user_id');
		if (saveError || data.length === 0) {
			console.error('Choosing the photos failed', saveError?.code, saveError?.message);
			return fail(500, { photoProblem: 'kind' });
		}
		return { photoSaved: 'kind' };
	},

	removePhoto: async ({ request, locals }) => {
		const of = formText(await request.formData(), 'member');
		const rows = locals.supabase.from('member_photo').delete();
		const { error: deleteError } = await (of === 'both'
			? rows.eq('of_both', true)
			: rows.eq('user_id', of).eq('of_both', false));
		if (deleteError) {
			console.error('Removing a member photo failed', deleteError.code, deleteError.message);
			return fail(500, { photoProblem: of });
		}
		return { photoRemoved: of };
	},

	addTemplate: async ({ request, locals }) =>
		addTemplate(locals.supabase, await request.formData()),
	saveTemplate: async ({ request, locals }) =>
		saveTemplate(locals.supabase, await request.formData()),
	removeTemplate: async ({ request, locals }) =>
		removeTemplate(locals.supabase, await request.formData()),

	/** Saves the chosen options as the household's default, for the one-tap PDF (spec 7.5). */
	preset: async ({ request, locals }) => {
		const form = await request.formData();
		const options = parseSummaryOptions(form, formText(form, 'lang') === 'en' ? 'en' : 'sv');
		if (options.fields.length === 0) return fail(400, { presetProblem: 'fields' as const });

		const { data: profile } = await locals.supabase
			.from('profile')
			.select('household_id')
			.eq('id', locals.user!.id)
			.single();
		const { error: saveError } = await locals.supabase
			.from('household')
			.update({ summary_fields: options.fields, summary_language: options.language })
			.eq('id', profile?.household_id ?? '');
		if (saveError) {
			console.error('Saving summary defaults failed', saveError.code, saveError.message);
			return fail(500, { presetProblem: 'failed' as const });
		}
		return { presetSaved: true };
	},

	/** A share link for the chosen fields (spec 7.5): expires, can be revoked. */
	share: async ({ request, locals }) => {
		const form = await request.formData();
		const options = parseSummaryOptions(form, formText(form, 'lang') === 'en' ? 'en' : 'sv');
		const label = formText(form, 'label');
		const days = parseLinkDays(formText(form, 'days'));

		const values = { label, days: formText(form, 'days') };
		if (options.fields.length === 0) return fail(400, { shareProblem: 'fields' as const, values });
		if (days === null) return fail(400, { shareProblem: 'days' as const, values });
		if (label.length > 100) return fail(400, { shareProblem: 'label' as const, values });

		const { data: link, error: insertError } = await locals.supabase
			.from('share_link')
			.insert({
				label: label || null,
				fields: options.fields,
				rent_sek: options.rent,
				language: options.language,
				expires_at: new Date(Date.now() + days * 86_400_000).toISOString()
			})
			.select('id')
			.single();
		if (insertError) {
			console.error('Creating a share link failed', insertError.code, insertError.message);
			return fail(500, { shareProblem: 'failed' as const, values });
		}
		return { created: link.id };
	},

	revoke: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: revokeError } = await locals.supabase
			.from('share_link')
			.update({ revoked_at: new Date().toISOString() })
			.eq('id', id)
			.is('revoked_at', null);
		if (revokeError) {
			console.error('Revoking a share link failed', revokeError.code, revokeError.message);
			return fail(500, { linkError: id });
		}
		return { revoked: id };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: deleteError } = await locals.supabase.from('share_link').delete().eq('id', id);
		if (deleteError) {
			console.error('Deleting a share link failed', deleteError.code, deleteError.message);
			return fail(500, { linkError: id });
		}
		return { removed: id };
	}
};
