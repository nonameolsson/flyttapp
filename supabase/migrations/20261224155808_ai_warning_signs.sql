-- Signs of a rental scam that the AI finds (issue #21, spec 7.9). The listing
-- summary's call looks for them, so they are saved beside the summary and, like
-- it, shared by listings with the same text. Null: the home was not checked.

alter table public.listing_summary
	add column warning_signs jsonb
		check (warning_signs is null
			or (jsonb_typeof(warning_signs) = 'array' and jsonb_array_length(warning_signs) <= 6));

comment on column public.listing_summary.warning_signs is
	'Signs of a rental scam found in the text, each with its quote (issue #21). Null when not checked.';

-- Live listings with text that the summary run has something to do for: no
-- summary, one made from older text, or one made before signs were looked for
-- on a home that is checked for them. New summaries come first, newest first.
-- A home is checked when every source is one of these; the app's
-- CHECKED_SOURCES (src/lib/listings/ai-signs.ts) repeats the list.
drop function public.pending_listing_summaries(integer);

create function public.pending_listing_summaries(p_limit integer default 40)
returns table (
	id uuid,
	title text,
	description text,
	type text,
	area text,
	rooms numeric,
	size_m2 numeric,
	rent_sek integer,
	available_from date,
	available_to date,
	contract_type text,
	furnished boolean,
	text_hash text,
	check_signs boolean,
	check_only boolean,
	is_new boolean
)
language sql
stable
security definer
set search_path = ''
as $$
	select l.id, l.title, l.description, l.type, l.area, l.rooms, l.size_m2, l.rent_sek,
		l.available_from, l.available_to, l.contract_type, l.furnished,
		public.listing_text_hash(l.title, l.description),
		checked.signs,
		current.summary,
		l.first_seen_at > now() - interval '1 day'
	from public.listing l
	left join public.listing_summary s on s.listing_id = l.id
	cross join lateral (
		select not exists (
			select 1 from public.listing_source ls
			where ls.listing_id = l.id and ls.source not in ('manual', 'facebook', 'qasa')
		) as signs
	) checked
	cross join lateral (
		select coalesce(s.text_hash = public.listing_text_hash(l.title, l.description), false)
			as summary
	) current
	where l.removed_at is null
		and coalesce(l.description, '') <> ''
		and (not current.summary or (checked.signs and s.warning_signs is null))
	order by current.summary, l.first_seen_at desc
	limit least(greatest(coalesce(p_limit, 40), 0), 200);
$$;

revoke execute on function public.pending_listing_summaries(integer) from public, anon, authenticated;
grant execute on function public.pending_listing_summaries(integer) to service_role;

-- The hourly run's stage that does the new homes before the alerts.
alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'warning_signs', 'alerts', 'digests', 'reminders',
		'listing_changes', 'queue_reminders', 'move_reminders', 'vacancy_pages',
		'status_notices', 'prune_notifications', 'viewing_photos', 'summaries', 'surroundings'
	));
