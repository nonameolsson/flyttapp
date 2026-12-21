-- What changed on a followed landlord's vacancy page (issue #160, follows
-- #51; spec 5, 7.4, 7.10, 9).
--
-- Each hourly read of a vacancy page already keeps a hash of the page's text
-- outside the homes read from it. Now the text itself is kept too, so a
-- recorded change holds the text before and after. The hourly run then asks
-- the small AI model for one sentence in Swedish and English about what
-- changed ("A two-room flat on Storgatan was added"), saved on the change.
-- The notice and /landlords/[id]/vacancies show it, labelled as AI; without
-- it they say what they said before. Only the landlord's public page text is
-- kept and sent.
--
-- Safe to apply while the current app runs: new nullable columns, a new
-- four-argument record_vacancy_page() next to the three-argument one the
-- running app calls (left as it is; drop it in a later release),
-- pending_vacancy_page_notices() returns two more keys per change, and a new
-- function for members.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.vacancy_page
	add column page_text text check (char_length(page_text) <= 20000);

comment on column public.vacancy_page.page_text is
	'The page''s text outside the homes read from it, from the last read (pageText()), to compare with the next.';

alter table public.vacancy_page_change
	add column before_text text check (char_length(before_text) <= 20000),
	add column after_text text check (char_length(after_text) <= 20000),
	-- The AI sentence about what changed; null until described, or when it
	-- could not be.
	add column summary_sv text check (char_length(summary_sv) between 1 and 300),
	add column summary_en text check (char_length(summary_en) between 1 and 300),
	add column summary_model text check (char_length(summary_model) <= 100),
	-- When the description was tried (made or failed), so it is tried once.
	add column described_at timestamptz;

create index vacancy_page_change_undescribed_idx
	on public.vacancy_page_change (detected_at)
	where described_at is null;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- As record_vacancy_page(text, text, integer) in
-- 20261220580000_vacancy_page_changes.sql, plus the page's text: it is kept
-- with the hash, and a recorded change holds the text from the previous
-- read (before_text) and this one (after_text).
create function public.record_vacancy_page(
	p_landlord text,
	p_hash text,
	p_new integer,
	p_text text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_old text;
	v_old_text text;
begin
	select v.text_hash, v.page_text into v_old, v_old_text
	from public.vacancy_page v
	where v.landlord_id = p_landlord
	for update;

	insert into public.vacancy_page (landlord_id, text_hash, page_text)
	values (p_landlord, p_hash, p_text)
	on conflict (landlord_id) do update set
		text_hash = excluded.text_hash,
		page_text = excluded.page_text,
		checked_at = now(),
		changed_at = case
			when public.vacancy_page.text_hash = excluded.text_hash then public.vacancy_page.changed_at
			else now()
		end;

	if v_old is null or v_old = p_hash or coalesce(p_new, 0) > 0 then
		return false;
	end if;
	if exists (
		select 1 from public.vacancy_page_change c
		where c.landlord_id = p_landlord and c.detected_at > now() - interval '20 hours'
	) then
		return false;
	end if;

	insert into public.vacancy_page_change (landlord_id, before_text, after_text)
	values (p_landlord, v_old_text, p_text);
	return true;
end;
$$;

revoke all on function public.record_vacancy_page(text, text, integer, text)
	from public, anon, authenticated;
grant execute on function public.record_vacancy_page(text, text, integer, text) to service_role;

-- As in 20261220580000_vacancy_page_changes.sql, plus each change's AI
-- sentence (summary_sv, summary_en; null without one).
create or replace function public.pending_vacancy_page_notices()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(recipient), '[]'::jsonb)
	from (
		select jsonb_build_object(
			'user_id', p.id,
			'language', p.language,
			'preferences', jsonb_build_object(
				'quiet_hours_start', up.quiet_hours_start,
				'quiet_hours_end', up.quiet_hours_end,
				'time_zone', up.time_zone
			),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'changes', changes.list
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)) as list
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', c.id,
				'landlord_id', l.id,
				'landlord', l.name,
				'detected_at', c.detected_at,
				'summary_sv', c.summary_sv,
				'summary_en', c.summary_en
			) order by c.detected_at, c.id) as list
			from public.vacancy_page_change c
			join public.landlord l on l.id = c.landlord_id
			where l.vacancy_url is not null
				and c.detected_at > now() - interval '2 days'
				and exists (
					select 1 from public.search_area a
					where a.household_id = p.household_id and l.id = any (a.landlords)
				)
				and not exists (
					select 1 from public.vacancy_page_notice n
					where n.change_id = c.id and n.user_id = p.id
				)
		) changes
		where p.household_id is not null
			and changes.list is not null
	) recipients;
$$;

-- The changes on a landlord's vacancy page that the signed-in member was
-- told about in the last 30 days, newest first (at most five), for
-- /landlords/[id]/vacancies: [{ detected_at, summary_sv, summary_en }].
create function public.vacancy_page_changes(p_landlord text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'detected_at', c.detected_at,
		'summary_sv', c.summary_sv,
		'summary_en', c.summary_en
	) order by c.detected_at desc), '[]'::jsonb)
	from (
		select c.detected_at, c.summary_sv, c.summary_en
		from public.vacancy_page_change c
		where c.landlord_id = p_landlord
			and c.detected_at > now() - interval '30 days'
			and exists (
				select 1 from public.vacancy_page_notice n
				where n.change_id = c.id and n.user_id = (select auth.uid())
			)
		order by c.detected_at desc
		limit 5
	) c;
$$;

revoke all on function public.vacancy_page_changes(text) from public, anon;
grant execute on function public.vacancy_page_changes(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

-- The fetch endpoint (secret key) saves the AI sentence.
grant update (summary_sv, summary_en, summary_model, described_at)
	on public.vacancy_page_change to service_role;
