-- Asking the other member what they think of a home (spec 7.3, 7.4, issue #406).
--
-- One row per member, home and stage: what that member thinks, and who asked
-- them and when. A new question clears nothing; the old answer stays until it
-- is changed. An answer never changes a status, hides a home or moves the
-- score. Members write only through the three functions below, since a question
-- is written on the other member's row.
--
-- What is to be told waits in public.opinion_notice, like status_notice: the
-- app sends it once it has settled, and the hourly run sends what was held.
--
-- Safe to apply while the current app runs: two new tables, new functions, a
-- check that only widens, and private.detach_member() and
-- public.export_my_data() do what they did and also cover the new table. The
-- running app writes neither of the two new kinds.

create table public.listing_opinion (
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null references public.household (id) on delete cascade,
	-- Whose opinion it is.
	user_id uuid not null references public.profile (id) on delete cascade,
	-- What is asked follows where the home is: see it, go on after the viewing,
	-- or say yes to the offer (src/lib/listings/opinions.ts).
	stage text not null check (stage in ('see', 'go_on', 'offer')),
	answer text check (answer in ('yes', 'unsure', 'no')),
	words text check (
		char_length(words) between 1 and 200 and not private.has_personnummer(words)
	),
	answered_at timestamptz,
	-- The latest question to this member. It is open until they answer after it.
	asked_by uuid references public.profile (id) on delete set null,
	asked_at timestamptz,
	-- When a notice about a question was last queued: at most one a day.
	noticed_at timestamptz,
	primary key (listing_id, user_id, stage),
	check ((answer is null) = (answered_at is null)),
	check (words is null or answer is not null)
);

comment on table public.listing_opinion is
	'What each member thinks of a home at each stage, and who asked them (spec 7.3). Never changes a status or the score.';

create index listing_opinion_household_id_idx on public.listing_opinion (household_id);
create index listing_opinion_user_id_idx on public.listing_opinion (user_id);
create index listing_opinion_asked_by_idx on public.listing_opinion (asked_by);

create table public.opinion_notice (
	listing_id uuid not null references public.listing (id) on delete cascade,
	stage text not null check (stage in ('see', 'go_on', 'offer')),
	-- Who is to be told.
	user_id uuid not null references public.profile (id) on delete cascade,
	-- That they are asked, or what the one they asked has answered.
	kind text not null check (kind in ('question', 'opinion')),
	created_at timestamptz not null default clock_timestamp(),
	primary key (listing_id, stage, user_id, kind)
);

comment on table public.opinion_notice is
	'Questions and answers about homes a member has not been told of yet; deleted once they are (spec 7.4).';

create index opinion_notice_user_id_idx on public.opinion_notice (user_id);

-- ---------------------------------------------------------------------------
-- Asking, taking it back and answering
-- ---------------------------------------------------------------------------

-- The caller's household, when the listing is theirs.
create function private.household_of_own_listing(p_listing uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_household uuid;
begin
	select l.household_id into v_household
		from public.listing l
		where l.id = p_listing and l.household_id = private.current_household_id();
	if v_household is null then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	return v_household;
end;
$$;

revoke all on function private.household_of_own_listing(uuid) from public;

-- Asks the household's other member. Asked again within a day about the same
-- home and stage, the question stands but sends no second notice.
create function public.ask_opinion(p_listing uuid, p_stage text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_me uuid := (select auth.uid());
	v_household uuid := private.household_of_own_listing(p_listing);
	v_other uuid;
	v_noticed timestamptz;
begin
	select p.id into v_other from public.profile p
		where p.household_id = v_household and p.id <> v_me
		limit 1;
	if v_other is null then
		raise exception 'no_other_member' using errcode = 'P0001';
	end if;

	insert into public.listing_opinion as o
			(listing_id, household_id, user_id, stage, asked_by, asked_at)
		values (p_listing, v_household, v_other, p_stage, v_me, clock_timestamp())
		on conflict (listing_id, user_id, stage) do update
			set asked_by = excluded.asked_by, asked_at = excluded.asked_at
		returning o.noticed_at into v_noticed;

	if v_noticed is null or v_noticed < now() - interval '1 day' then
		insert into public.opinion_notice (listing_id, stage, user_id, kind)
			values (p_listing, p_stage, v_other, 'question')
			on conflict do nothing;
		update public.listing_opinion set noticed_at = clock_timestamp()
			where listing_id = p_listing and user_id = v_other and stage = p_stage;
	end if;
end;
$$;

-- Takes the caller's open question back. One not told of yet never is.
create function public.take_back_question(p_listing uuid, p_stage text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_other uuid;
	v_untold boolean;
begin
	perform private.household_of_own_listing(p_listing);
	update public.listing_opinion o set asked_by = null, asked_at = null
		where o.listing_id = p_listing and o.stage = p_stage
			and o.asked_by = (select auth.uid())
			and (o.answered_at is null or o.answered_at < o.asked_at)
		returning o.user_id into v_other;
	if v_other is null then
		return;
	end if;
	delete from public.opinion_notice n
		where n.listing_id = p_listing and n.stage = p_stage
			and n.user_id = v_other and n.kind = 'question';
	v_untold := found;
	if v_untold then
		update public.listing_opinion set noticed_at = null
			where listing_id = p_listing and user_id = v_other and stage = p_stage;
		delete from public.listing_opinion
			where listing_id = p_listing and user_id = v_other and stage = p_stage
				and answer is null;
	end if;
end;
$$;

-- The caller's own answer, asked for or not, in place of any earlier one. The
-- one who asked is told once: of the answer that closes the question.
create function public.give_opinion(
	p_listing uuid, p_stage text, p_answer text, p_words text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_me uuid := (select auth.uid());
	v_household uuid := private.household_of_own_listing(p_listing);
	v_asker uuid;
begin
	if p_answer is null then
		raise exception 'answer_missing' using errcode = '22004';
	end if;
	select o.asked_by into v_asker from public.listing_opinion o
		where o.listing_id = p_listing and o.user_id = v_me and o.stage = p_stage
			and (o.answered_at is null or o.answered_at < o.asked_at)
		for update;

	insert into public.listing_opinion
			(listing_id, household_id, user_id, stage, answer, words, answered_at)
		values (
			p_listing, v_household, v_me, p_stage, p_answer,
			nullif(btrim(p_words), ''), clock_timestamp()
		)
		on conflict (listing_id, user_id, stage) do update
			set answer = excluded.answer, words = excluded.words,
				answered_at = excluded.answered_at;

	-- They have seen the question: nothing to tell them of it.
	delete from public.opinion_notice n
		where n.listing_id = p_listing and n.stage = p_stage
			and n.user_id = v_me and n.kind = 'question';
	if v_asker is not null then
		insert into public.opinion_notice (listing_id, stage, user_id, kind)
			values (p_listing, p_stage, v_asker, 'opinion')
			on conflict do nothing;
	end if;
end;
$$;

revoke all on function public.ask_opinion(uuid, text) from public, anon;
revoke all on function public.take_back_question(uuid, text) from public, anon;
revoke all on function public.give_opinion(uuid, text, text, text) from public, anon;
grant execute on function public.ask_opinion(uuid, text) to authenticated;
grant execute on function public.take_back_question(uuid, text) to authenticated;
grant execute on function public.give_opinion(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- What to send
-- ---------------------------------------------------------------------------

-- Everything the server needs to tell members, as one JSON array with an
-- entry per member:
--   { user_id, language, preferences: {...}, subscriptions: [...],
--     items: [{ kind, stage, created_at, listing: {...}, other_name,
--               answer, words }] }
-- A question or answer waits until it is 15 seconds old, so one taken back or
-- changed at once is not told as it first was. Left out: a question no longer
-- open, hidden homes, homes that came to nothing or are signed, and what is
-- older than three days. `p_listing` limits it to one listing.
create function public.pending_opinion_notices(p_listing uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'user_id', p.id,
		'language', p.language,
		'preferences', jsonb_build_object(
			'quiet_hours_start', up.quiet_hours_start,
			'quiet_hours_end', up.quiet_hours_end,
			'time_zone', up.time_zone
		),
		'subscriptions', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth
			)), '[]'::jsonb)
			from public.push_subscription d
			where d.user_id = p.id
		),
		'items', items.list
	)), '[]'::jsonb)
	from public.profile p
	join public.user_preferences up on up.user_id = p.id
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'kind', n.kind,
			'stage', n.stage,
			'created_at', n.created_at,
			'listing', jsonb_build_object(
				'id', l.id, 'title', l.title, 'address', l.address, 'area', l.area,
				'rent_sek', l.rent_sek, 'rooms', l.rooms
			),
			'other_name', who.display_name,
			'answer', case when n.kind = 'opinion' then o.answer end,
			'words', case when n.kind = 'opinion' then o.words end
		) order by n.created_at) as list
		from public.opinion_notice n
		join public.listing l on l.id = n.listing_id and l.household_id = p.household_id
		join public.listing_opinion o
			on o.listing_id = n.listing_id and o.stage = n.stage
			and case n.kind
				when 'question' then o.user_id = n.user_id
					and o.asked_by is not null
					and (o.answered_at is null or o.answered_at < o.asked_at)
				else o.user_id <> n.user_id and o.answer is not null
			end
		left join public.profile who
			on who.id = case n.kind when 'question' then o.asked_by else o.user_id end
		where n.user_id = p.id
			and (p_listing is null or n.listing_id = p_listing)
			and n.created_at > now() - interval '3 days'
			and case n.kind when 'question' then o.asked_at else o.answered_at end
				<= now() - interval '15 seconds'
			and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
			and coalesce((
				select s.status from public.listing_status s
				where s.listing_id = l.id
				order by s.changed_at desc
				limit 1
			), 'new') not in ('rejected', 'declined', 'signed')
	) items
	where items.list is not null;
$$;

revoke all on function public.pending_opinion_notices(uuid) from public, anon, authenticated;
grant execute on function public.pending_opinion_notices(uuid) to service_role;

-- The in-app list: that the member is asked, and what the other one answered.
alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change', 'listing_change', 'note',
			'answer', 'follow_up', 'question', 'opinion'
		)
	);

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.listing_opinion enable row level security;
revoke all on public.listing_opinion from anon, authenticated;
grant select on public.listing_opinion to authenticated;

create policy "Members read their household's opinions"
	on public.listing_opinion for select to authenticated
	using (household_id = (select private.current_household_id()));

-- Only the server reads and clears the queue; it holds ids for minutes, so it
-- is not part of export_my_data() (the opinions and what was sent are).
alter table public.opinion_notice enable row level security;
revoke all on public.opinion_notice from anon, authenticated;
grant select, insert, update, delete on public.opinion_notice to service_role;

-- ---------------------------------------------------------------------------
-- Leaving the household, and the data download
-- ---------------------------------------------------------------------------

-- As before, and a member's opinions and questions go with them.
create or replace function private.detach_member(p_user_id uuid, p_household_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.finance_profile where user_id = p_user_id;
	delete from public.housing_queue where user_id = p_user_id and household_id = p_household_id;
	delete from public.listing_rating where user_id = p_user_id and household_id = p_household_id;
	-- What they thought of a home goes with them, and so do their questions.
	delete from public.listing_opinion where user_id = p_user_id and household_id = p_household_id;
	update public.listing_opinion set asked_by = null, asked_at = null
		where asked_by = p_user_id and household_id = p_household_id;
	delete from public.opinion_notice n
		using public.listing l
		where n.listing_id = l.id and l.household_id = p_household_id;
	-- The plan stays with the household. What was about the leaver's own old
	-- home goes with them; the rest of their tasks belong to nobody in particular.
	delete from public.move_task
		where home_of = p_user_id and household_id = p_household_id;
	update public.move_task set assignee_id = null
		where assignee_id = p_user_id and household_id = p_household_id;
	delete from public.move_reminder where user_id = p_user_id;
	delete from public.alert a
		using public.listing l
		where a.listing_id = l.id and a.user_id = p_user_id and l.household_id = p_household_id;
	delete from public.reminder r
		using public.listing l
		where r.listing_id = l.id and r.user_id = p_user_id and l.household_id = p_household_id;
	update public.profile set
		household_id = null,
		left_household_name = (select name from public.household where id = p_household_id),
		left_household_reason = p_reason,
		left_household_at = now()
		where id = p_user_id and household_id = p_household_id;
end;
$$;

-- As before, and each home has the members' opinions ("listing_opinion").
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_household_id uuid;
	v_profile public.profile;
	v_household jsonb := null;
	v_search_areas jsonb := '[]';
	v_places jsonb := '[]';
	v_queues jsonb := '[]';
	v_checks jsonb := '[]';
	v_furniture jsonb := '[]';
	v_listings jsonb := '[]';
	v_move_plans jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
	v_shortlists jsonb := '[]';
	v_model_links jsonb := '[]';
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	select * into v_profile from public.profile where id = v_user_id;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	v_household_id := v_profile.household_id;

	-- The household's shared data. Everything here is filtered by the user's
	-- own household, because a security definer function bypasses RLS.
	if v_household_id is not null then
		select private.export_row(
				to_jsonb(h), v_user_id,
				array['areas_changed_at', 'areas_fetched_at'], array['created_by']
			)
		into v_household
		from public.household h
		where h.id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(a), v_user_id, array['household_id']) order by a.created_at, a.id
			), '[]')
		into v_search_areas
		from public.search_area a
		where a.household_id = v_household_id;

		-- The household's own places (work, school, family). Default places
		-- come from OpenStreetMap and are left out.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(p), v_user_id,
					array['household_id', 'search_area_id', 'osm_id', 'is_default'], array['created_by']
				) order by p.created_at, p.id
			), '[]')
		into v_places
		from public.place p
		where p.household_id = v_household_id and not p.is_default;

		-- The household's housing queues, the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(q), v_user_id, array['household_id'], array['user_id'])
				order by q.created_at, q.id
			), '[]')
		into v_queues
		from public.housing_queue q
		where q.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(f), v_user_id, array['household_id']) order by f.created_at, f.id
			), '[]')
		into v_furniture
		from public.furniture f
		where f.household_id = v_household_id;

		-- The household's checklist (spec 7.5), the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(c), v_user_id, array['household_id'], array['user_id', 'updated_by']
				) order by c.user_id = v_user_id desc, c.item
			), '[]')
		into v_checks
		from public.application_check c
		where c.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(l), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'listing_source', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(s), v_user_id,
									array['household_id', 'listing_id', 'raw_payload']
								) order by s.created_at, s.id
							), '[]')
						from public.listing_source s
						where s.listing_id = l.id and s.household_id = v_household_id
					),
					'listing_image', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(i), v_user_id, array['household_id', 'listing_id']
								) order by i.position, i.id
							), '[]')
						from public.listing_image i
						where i.listing_id = l.id and i.household_id = v_household_id
					),
					'listing_status', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(st), v_user_id,
									array['household_id', 'listing_id'], array['changed_by']
								) order by st.changed_at, st.id
							), '[]')
						from public.listing_status st
						where st.listing_id = l.id and st.household_id = v_household_id
					),
					'listing_change', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(lc), v_user_id, array['household_id', 'listing_id']
								) order by lc.changed_at, lc.id
							), '[]')
						from public.listing_change lc
						where lc.listing_id = l.id and lc.household_id = v_household_id
					),
					'listing_note', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(n), v_user_id,
									array['household_id', 'listing_id'], array['author_id']
								) order by n.created_at, n.id
							), '[]')
						from public.listing_note n
						where n.listing_id = l.id and n.household_id = v_household_id
					),
					'listing_hidden', (
						select private.export_row(
								to_jsonb(hd), v_user_id,
								array['household_id', 'listing_id'], array['hidden_by']
							)
						from public.listing_hidden hd
						where hd.listing_id = l.id and hd.household_id = v_household_id
					),
					'listing_rating', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(r), v_user_id,
									array['household_id', 'listing_id'], array['user_id']
								) order by r.user_id = v_user_id desc, r.updated_at
							), '[]')
						from public.listing_rating r
						where r.listing_id = l.id and r.household_id = v_household_id
							and (
								r.user_id = v_user_id
								or exists (
									select 1 from public.listing_rating mine
									where mine.listing_id = l.id and mine.user_id = v_user_id
								)
							)
					),
					-- What each member thinks of the home, which both can see.
					'listing_opinion', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(op), v_user_id,
									array['household_id', 'listing_id', 'noticed_at'],
									array['user_id', 'asked_by']
								) order by op.user_id = v_user_id desc, op.stage
							), '[]')
						from public.listing_opinion op
						where op.listing_id = l.id and op.household_id = v_household_id
							and num_nonnulls(op.answer, op.asked_at) > 0
					),
					'scam_flag', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(sf), v_user_id,
									array['household_id', 'listing_id'], array['created_by']
								) order by sf.created_at, sf.id
							), '[]')
						from public.scam_flag sf
						where sf.listing_id = l.id and sf.household_id = v_household_id
					),
					'signing_check', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(sc), v_user_id,
									array['household_id', 'listing_id'], array['updated_by']
								) order by sc.created_at, sc.step
							), '[]')
						from public.signing_check sc
						where sc.listing_id = l.id and sc.household_id = v_household_id
					),
					'viewing_check', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vc), v_user_id,
									array['household_id', 'listing_id'], array['updated_by']
								) order by vc.created_at, vc.item
							), '[]')
						from public.viewing_check vc
						where vc.listing_id = l.id and vc.household_id = v_household_id
					),
					'plan_scale', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(ps), v_user_id, array['household_id', 'listing_id']
								) order by ps.plan_url
							), '[]')
						from public.plan_scale ps
						where ps.listing_id = l.id and ps.household_id = v_household_id
					),
					'furniture_place', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(fp), v_user_id, array['household_id', 'listing_id']
								) order by fp.plan_url, fp.furniture_id
							), '[]')
						from public.furniture_place fp
						where fp.listing_id = l.id and fp.household_id = v_household_id
					),
					'plan_rooms', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pr), v_user_id, array['household_id', 'listing_id']
								) order by pr.plan_url
							), '[]')
						from public.plan_rooms pr
						where pr.listing_id = l.id and pr.household_id = v_household_id
					),
					'plan_correction', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(po), v_user_id, array['household_id', 'listing_id']
								) order by po.plan_url
							), '[]')
						from public.plan_correction po
						where po.listing_id = l.id and po.household_id = v_household_id
					),
					'plan_cleared', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pc), v_user_id, array['household_id', 'listing_id']
								) order by pc.plan_url
							), '[]')
						from public.plan_cleared pc
						where pc.listing_id = l.id and pc.household_id = v_household_id
					),
					'plan_materials', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pm), v_user_id, array['household_id', 'listing_id']
								) order by pm.plan_url
							), '[]')
						from public.plan_materials pm
						where pm.listing_id = l.id and pm.household_id = v_household_id
					),
					'plan_door', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pd), v_user_id, array['household_id', 'listing_id'], array['updated_by']
								) order by pd.plan_url, pd.x, pd.y
							), '[]')
						from public.plan_door pd
						where pd.listing_id = l.id and pd.household_id = v_household_id
					),
					'plan_measure', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pe), v_user_id, array['household_id', 'listing_id'], array['updated_by']
								) order by pe.created_at, pe.plan_url, pe.room
							), '[]')
						from public.plan_measure pe
						where pe.listing_id = l.id and pe.household_id = v_household_id
					),
					-- When and by whom; the picture itself is on the listing's page.
					'viewing_photo', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vp), v_user_id,
									array['household_id', 'listing_id', 'path', 'small_path'],
									array['uploaded_by']
								) order by vp.created_at, vp.id
							), '[]')
						from public.viewing_photo vp
						where vp.listing_id = l.id and vp.household_id = v_household_id
							and vp.uploaded_at is not null
					),
					-- The inspection on moving in; the pictures are on its page.
					'move_in_inspection', (
						select private.export_row(
								to_jsonb(mi), v_user_id,
								array['household_id', 'listing_id'], array['created_by', 'updated_by']
							)
							|| jsonb_build_object(
								'inspection_room', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(ir), v_user_id,
												array['household_id', 'listing_id'], array['updated_by']
											) order by ir.position, ir.created_at, ir.id
										), '[]')
									from public.inspection_room ir
									where ir.listing_id = l.id and ir.household_id = v_household_id
								),
								'inspection_fault', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(f), v_user_id,
												array['household_id', 'listing_id'], array['created_by']
											) order by f.found_on, f.created_at, f.id
										), '[]')
									from public.inspection_fault f
									where f.listing_id = l.id and f.household_id = v_household_id
								),
								'inspection_photo', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(ip), v_user_id,
												array['household_id', 'listing_id', 'path', 'small_path'],
												array['uploaded_by']
											) order by ip.taken_at, ip.id
										), '[]')
									from public.inspection_photo ip
									where ip.listing_id = l.id and ip.household_id = v_household_id
										and ip.uploaded_at is not null
								)
							)
						from public.move_in_inspection mi
						where mi.listing_id = l.id and mi.household_id = v_household_id
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

		-- The household's moving plans with their tasks (spec 7.19).
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(mp), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'move_task', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mt), v_user_id,
									array['household_id', 'plan_id'], array['assignee_id', 'home_of']
								) order by mt.due_on, mt.id
							), '[]')
						from public.move_task mt
						where mt.plan_id = mp.id and mt.household_id = v_household_id
					),
					'moving_room', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mr), v_user_id, array['household_id', 'plan_id']
								) order by mr.created_at, mr.letter
							), '[]')
						from public.moving_room mr
						where mr.plan_id = mp.id and mr.household_id = v_household_id
					),
					'moving_piece', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mc), v_user_id,
									array['household_id', 'plan_id'], array['out_by', 'in_by']
								) order by mc.out_at, mc.furniture_id
							), '[]')
						from public.moving_piece mc
						where mc.plan_id = mp.id and mc.household_id = v_household_id
					),
					-- Links for helpers without their token, and views as timestamps only.
					'helper_link', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(hl), v_user_id,
									array['household_id', 'plan_id', 'token'], array['created_by']
								)
								|| jsonb_build_object(
									'views', (
										select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
										from public.helper_link_view v
										where v.helper_link_id = hl.id and v.household_id = v_household_id
									)
								) order by hl.created_at, hl.id
							), '[]')
						from public.helper_link hl
						where hl.plan_id = mp.id and hl.household_id = v_household_id
					),
					-- The pictures are on the boxes' page.
					'moving_box', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mb), v_user_id,
									array['household_id', 'plan_id'], array['created_by', 'updated_by', 'out_by', 'in_by', 'done_by']
								)
								|| jsonb_build_object(
									'moving_box_photo', (
										select coalesce(jsonb_agg(
												private.export_row(
													to_jsonb(bp), v_user_id,
													array['household_id', 'plan_id', 'box_id', 'path', 'small_path'],
													array['uploaded_by']
												) order by bp.taken_at, bp.id
											), '[]')
										from public.moving_box_photo bp
										where bp.box_id = mb.id and bp.household_id = v_household_id
											and bp.uploaded_at is not null
									)
								) order by mb.number
							), '[]')
						from public.moving_box mb
						where mb.plan_id = mp.id and mb.household_id = v_household_id
					)
				) order by mp.created_at, mp.id
			), '[]')
		into v_move_plans
		from public.move_plan mp
		where mp.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(t), v_user_id, array['household_id'], array['created_by']
				) order by t.created_at, t.id
			), '[]')
		into v_templates
		from public.message_template t
		where t.household_id = v_household_id;

		-- Share links without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				jsonb_build_object(
					'id', k.id,
					'label', k.label,
					'fields', k.fields,
					'rent_sek', k.rent_sek,
					'language', k.language,
					'created_by', private.export_author(k.created_by, v_user_id),
					'created_at', k.created_at,
					'expires_at', k.expires_at,
					'revoked_at', k.revoked_at,
					'view_count', (
						select count(*) from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					),
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					)
				) order by k.created_at, k.id
			), '[]')
		into v_share_links
		from public.share_link k
		where k.household_id = v_household_id;

		-- Shortlists without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(s), v_user_id, array['household_id', 'token'], array['created_by']
				) || jsonb_build_object(
					'listing_ids', (
						select coalesce(jsonb_agg(sl.listing_id order by sl.position), '[]')
						from public.shortlist_listing sl
						where sl.shortlist_id = s.id and sl.household_id = v_household_id
					),
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.shortlist_view v
						where v.shortlist_id = s.id and v.household_id = v_household_id
					)
				) order by s.created_at, s.id
			), '[]')
		into v_shortlists
		from public.shortlist s
		where s.household_id = v_household_id;

		-- Links to a home in 3D without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(k), v_user_id, array['household_id', 'token', 'ratio'], array['created_by']
				) || jsonb_build_object(
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.model_link_view v
						where v.model_link_id = k.id and v.household_id = v_household_id
					)
				) order by k.created_at, k.id
			), '[]')
		into v_model_links
		from public.model_link k
		where k.household_id = v_household_id;
	end if;

	return jsonb_build_object(
		'exported_at', now(),
		'format_version', 1,

		-- About the user.
		'profile', jsonb_build_object(
			'id', v_profile.id,
			'email', v_profile.email,
			'display_name', v_profile.display_name,
			'language', v_profile.language,
			'phone', v_profile.phone,
			'share_email', v_profile.share_email,
			'created_at', v_profile.created_at,
			'household_id', v_profile.household_id,
			'household_name', (select h.name from public.household h where h.id = v_household_id)
		),
		'user_preferences', (
			select private.export_row(to_jsonb(p), v_user_id, array['user_id'])
			from public.user_preferences p
			where p.user_id = v_user_id
		),
		'finance_profile', (
			select private.export_row(
					to_jsonb(f), v_user_id, array['user_id', 'household_id'], array['updated_by']
				)
			from public.finance_profile f
			where f.user_id = v_user_id
		),
		-- The member's own photo for landlords, as base64.
		'member_photo', (
			select private.export_row(to_jsonb(mp), v_user_id, array['user_id', 'household_id'])
			from public.member_photo mp
			where mp.user_id = v_user_id and not mp.of_both
		),
		-- The household's photo of both members, whoever added it: it shows the user.
		'photo_of_both', (
			select private.export_row(to_jsonb(mp), v_user_id, array['household_id', 'of_both'], array['user_id'])
			from public.member_photo mp
			where mp.household_id = v_household_id and mp.of_both
		),
		-- One entry per device. The endpoint and keys are credentials for
		-- sending to the device and are left out.
		'push_subscription', (
			select coalesce(jsonb_agg(
					jsonb_build_object('id', ps.id, 'created_at', ps.created_at)
					order by ps.created_at, ps.id
				), '[]')
			from public.push_subscription ps
			where ps.user_id = v_user_id
		),
		'alert', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(a), v_user_id, array['user_id']) order by a.created_at, a.id
				), '[]')
			from public.alert a
			where a.user_id = v_user_id
		),
		'reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.reminder r
			where r.user_id = v_user_id
		),
		'listing_change_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.change_id
				), '[]')
			from public.listing_change_notice n
			where n.user_id = v_user_id
		),
		'queue_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.queue_reminder r
			where r.user_id = v_user_id
		),
		'move_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.move_reminder r
			where r.user_id = v_user_id
		),
		'digest', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(d), v_user_id, array['user_id']) order by d.created_at, d.id
				), '[]')
			from public.digest d
			where d.user_id = v_user_id
		),
		'vacancy_page_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.vacancy_page_notice n
			where n.user_id = v_user_id
		),
		'notification', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.notification n
			where n.user_id = v_user_id
		),
		'app_admin', exists (select 1 from public.app_admin a where a.user_id = v_user_id),
		'admin_action', (
			select coalesce(jsonb_agg(
					jsonb_build_object('action', l.action, 'created_at', l.created_at)
					order by l.created_at, l.id
				), '[]')
			from public.admin_action l
			where l.admin_id = v_user_id
		),
		'landlord_suggestion', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(s), v_user_id, array['household_id', 'suggested_by']
					) order by s.created_at, s.id
				), '[]')
			from public.landlord_suggestion s
			where s.suggested_by = v_user_id
		),
		-- Only invitations the user sent, with the address they typed.
		'household_invitation', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(i), v_user_id, array['household_id', 'invited_by']
					) order by i.created_at, i.id
				), '[]')
			from public.household_invitation i
			where i.invited_by = v_user_id
		),

		-- The household's shared data (empty without a household).
		'household', v_household,
		'search_area', v_search_areas,
		'place', v_places,
		'housing_queue', v_queues,
		'application_check', v_checks,
		'furniture', v_furniture,
		'listing', v_listings,
		'move_plan', v_move_plans,
		'message_template', v_templates,
		'share_link', v_share_links,
		'shortlist', v_shortlists,
		'model_link', v_model_links
	);
end;
$$;

