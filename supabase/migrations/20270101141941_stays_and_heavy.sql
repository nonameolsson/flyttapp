-- When a friend can stay, and what is heavy (issue #454, spec 7.19): a yes to a part can be for
-- part of its time, and the invite says what is heavy to carry before anyone answers.
--
-- Safe to apply while the current app runs: new columns may be empty, new arguments have
-- defaults that leave what was said before, and the current app does not read the new fields.

alter table public.move_helper_part
	-- When they can, as they said it; null is from the part's start, or to its end.
	add column stays_from time(0),
	add column stays_until time(0),
	add check (stays_until > stays_from);

comment on column public.move_helper_part.stays_from is
	'From when a friend can help with the part; null is from its start (spec 7.19).';

-- ---------------------------------------------------------------------------
-- What is heavy
-- ---------------------------------------------------------------------------

alter table public.furniture add unique (id, household_id);

create table public.move_heavy (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id(),
	plan_id uuid not null,
	-- A piece of the household's own, whose name follows it, or something they wrote.
	furniture_id uuid,
	name text check (
		char_length(btrim(name)) between 1 and 40 and name !~ '[[:cntrl:]]'
		and not private.has_personnummer(name)
	),
	created_at timestamptz not null default now(),
	check ((furniture_id is null) <> (name is null)),
	unique (plan_id, furniture_id),
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade,
	foreign key (furniture_id, household_id)
		references public.furniture (id, household_id) on delete cascade
);

comment on table public.move_heavy is
	'What the household says is heavy, shown in the invite to friends (spec 7.19).';

create index move_heavy_plan_id_idx on public.move_heavy (plan_id, household_id);
create index move_heavy_household_id_idx on public.move_heavy (household_id);
create index move_heavy_furniture_id_idx on public.move_heavy (furniture_id, household_id);

alter table public.move_heavy enable row level security;
revoke all on public.move_heavy from anon, authenticated;
grant select, delete on public.move_heavy to authenticated;
grant insert (plan_id, furniture_id, name) on public.move_heavy to authenticated;
grant select, insert, update, delete on public.move_heavy to service_role;

create policy "Members see what is heavy" on public.move_heavy
	for select to authenticated using (household_id = (select private.current_household_id()));
create policy "Members say what is heavy" on public.move_heavy
	for insert to authenticated with check (household_id = (select private.current_household_id()));
create policy "Members take away what is heavy" on public.move_heavy
	for delete to authenticated using (household_id = (select private.current_household_id()));

-- More than this nobody reads before they answer.
create function private.limit_move_heavy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- Locked, so two phones cannot both take the last place.
	perform 1 from public.move_plan p
		where p.id = new.plan_id and p.household_id = new.household_id
		for no key update;
	if (select count(*) >= 12 from public.move_heavy h where h.plan_id = new.plan_id) then
		raise exception 'too_many_heavy' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.limit_move_heavy() from public;

create trigger move_heavy_limit
	before insert on public.move_heavy
	for each row execute function private.limit_move_heavy();

-- ---------------------------------------------------------------------------
-- What friends see
-- ---------------------------------------------------------------------------

-- {"from": "09:00", "until": null} as a time; p_stays is by part.
create function private.stay_time(p_stays jsonb, p_part_id uuid, p_end text)
returns time
language sql
immutable
set search_path = ''
as $$
	select nullif(p_stays -> p_part_id::text ->> p_end, '')::time(0);
$$;

revoke all on function private.stay_time(jsonb, uuid, text) from public;

-- Null for the whole part.
create function private.stay_payload(p_from time, p_until time)
returns jsonb
language sql
immutable
set search_path = ''
as $$
	select case when p_from is not null or p_until is not null then jsonb_build_object(
		'from', to_char(p_from, 'HH24:MI'), 'until', to_char(p_until, 'HH24:MI')
	) end;
$$;

revoke all on function private.stay_payload(time, time) from public;

-- As before, plus what is heavy and the hours of those who come only part of the time.
create or replace function private.invite_payload(p_plan_id uuid, p_on date, p_coming boolean, p_any boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'names', i.show_names,
		'keep_days', i.keep_days,
		-- The names only, and not of what stays behind.
		'heavy', (
			select coalesce(jsonb_agg(btrim(coalesce(f.name, mh.name)) order by mh.created_at, btrim(coalesce(f.name, mh.name))), '[]')
			from public.move_heavy mh
			left join public.furniture f on f.id = mh.furniture_id
			where mh.plan_id = p_plan_id and (mh.furniture_id is null or f.coming)
		),
		'parts', (
			select coalesce(jsonb_agg(private.move_part_payload(p, p_on, p_coming) || jsonb_build_object(
				'coming', (select count(*) from public.move_helper_part hp where hp.part_id = p.id),
				'who', (
					select coalesce(jsonb_agg(h.name order by h.answered_at, h.id), '[]')
					from public.move_helper_part hp
					join public.move_helper h on h.id = hp.helper_id
					where hp.part_id = p.id and i.show_names and h.named
				),
				-- Nobody's in particular. Not while the times are hidden, which they would give away.
				'stays', case
					when coalesce(private.shown_from(i.show_times, p.plan_id, p.day) <= p_on, false)
					then (
						select coalesce(jsonb_agg(private.stay_payload(hp.stays_from, hp.stays_until)
							order by hp.stays_from nulls first, hp.stays_until nulls last), '[]')
						from public.move_helper_part hp
						where hp.part_id = p.id
							and (hp.stays_from is not null or hp.stays_until is not null)
					)
					else '[]'
				end
			) order by p.day, p.starts_at nulls last, p.created_at, p.id), '[]')
			from public.move_part p
			where p.plan_id = p_plan_id
		)
	)
	from (
		select mi.show_names, mi.keep_days, mi.show_times from public.move_invite mi
		where mi.plan_id = p_plan_id and (mi.open or p_any)
		union all
		-- No choice has been made yet.
		select false, 14::smallint, 'now'
		where p_any and not exists (select 1 from public.move_invite mi where mi.plan_id = p_plan_id)
	) i;
$$;

-- As before, plus when they said that they can.
create or replace function public.my_move_answer(p_token text, p_guest uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'name', h.name,
		'note', h.message,
		'declined', h.declined,
		'named', h.named,
		'keep_days', least(h.keep_days, i.keep_days),
		'parts', (
			select coalesce(jsonb_agg(part.payload || jsonb_build_object(
				-- What they said yes to, when it has been moved since. A time that did not show
				-- then, or does not now, is no change.
				'was', case
					when hp.day <> p.day or (
						hp.time_known and part.payload -> 'times_from' = 'null'
						and hp.starts_at is distinct from p.starts_at and i.show_times <> 'never'
					)
					then jsonb_build_object(
						'day', hp.day,
						'starts_at', case when hp.time_known and part.payload -> 'times_from' = 'null'
							and i.show_times <> 'never'
							then to_char(hp.starts_at, 'HH24:MI') end
					) end,
				'stay', private.stay_payload(hp.stays_from, hp.stays_until)
			) order by p.day, p.starts_at nulls last, p.created_at, p.id), '[]')
			from public.move_helper_part hp
			join public.move_part p on p.id = hp.part_id
			cross join lateral (
				select private.move_part_payload(
					p, (now() at time zone 'Europe/Stockholm')::date, true
				) as payload
			) part
			where hp.helper_id = h.id
		)
	)
	from public.helper_link l
	join public.move_helper h on h.plan_id = l.plan_id
	join public.move_invite i on i.plan_id = l.plan_id
	where l.token = p_token and l.revoked_at is null and l.expires_at > now()
		and h.guest_id = p_guest;
$$;

-- One more argument, which the current app does not send.
drop function public.answer_move_invite(text, uuid, text, uuid[], boolean, text, boolean);
create function public.answer_move_invite(
	p_token text, p_guest uuid, p_name text, p_parts uuid[], p_declined boolean, p_note text,
	p_named boolean default false, p_stays jsonb default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_parts uuid[] := case when p_declined then '{}'::uuid[] else coalesce(p_parts, '{}') end;
	v_plan_id uuid := private.invited_plan(p_token);
	v_invite public.move_invite;
	v_id uuid;
begin
	if v_plan_id is null then
		raise exception 'invite_closed' using errcode = 'P0001';
	end if;
	-- One at a time, so that the limits hold; and closed meanwhile is closed.
	select * into v_invite from public.move_invite i where i.plan_id = v_plan_id for update;
	if not found or not v_invite.open then
		raise exception 'invite_closed' using errcode = 'P0001';
	end if;
	if private.current_household_id() = v_invite.household_id then
		raise exception 'invite_own' using errcode = 'P0001';
	end if;
	if p_guest is null or p_name is null
		or char_length(btrim(p_name)) not between 1 and 40 or p_name ~ '[[:cntrl:]]'
		or char_length(btrim(p_note)) > 200
		or private.has_personnummer(p_name) or private.has_personnummer(p_note)
		or cardinality(v_parts) > 12
	then
		raise exception 'invalid_answer' using errcode = 'P0001';
	end if;
	-- Only to parts that are still ahead.
	if (select count(distinct part) from unnest(v_parts) part) <> (
		select count(*) from public.move_part p
		where p.plan_id = v_plan_id and p.id = any (v_parts) and p.day >= v_today
	) then
		raise exception 'parts_changed' using errcode = 'P0001';
	end if;
	-- Some of the part's own time. While the page shows no time it asks for none, and a refusal
	-- here would tell when the part is.
	if exists (
		select 1 from public.move_part p
		cross join lateral (select
			private.stay_time(p_stays, p.id, 'from') as stays_from,
			private.stay_time(p_stays, p.id, 'until') as stays_until
		) s
		where p.id = any (v_parts)
			and private.shown_from(v_invite.show_times, p.plan_id, p.day) <= v_today
			and (s.stays_until <= s.stays_from or s.stays_until <= p.starts_at or s.stays_from >= p.ends_at)
	) then
		raise exception 'invalid_stay' using errcode = 'P0001';
	end if;
	if not coalesce(p_declined, false) and cardinality(v_parts) = 0 then
		raise exception 'invalid_answer' using errcode = 'P0001';
	end if;

	if v_invite.writes_since < now() - interval '1 hour' then
		update public.move_invite set writes_since = now(), writes = 1 where plan_id = v_plan_id;
	elsif v_invite.writes >= 120 then
		raise exception 'invite_busy' using errcode = 'P0001';
	else
		update public.move_invite set writes = writes + 1 where plan_id = v_plan_id;
	end if;

	select h.id into v_id from public.move_helper h
	where h.plan_id = v_plan_id and h.guest_id = p_guest;
	if v_id is null then
		if (select count(*) >= 40 from public.move_helper h
			where h.plan_id = v_plan_id and h.guest_id is not null)
		then
			raise exception 'invite_full' using errcode = 'P0001';
		end if;
		insert into public.move_helper (household_id, plan_id, guest_id, name)
		values (v_invite.household_id, v_plan_id, p_guest, btrim(p_name))
		returning id into v_id;
	end if;
	update public.move_helper set
		-- Another name may be another person's.
		told_apart = told_apart and lower(name) = lower(btrim(p_name)),
		name = btrim(p_name),
		message = nullif(btrim(p_note), ''),
		declined = coalesce(p_declined, false),
		corrected = false,
		-- Only what the page had told them: an older page, or another choice since, names nobody.
		named = coalesce(p_named, false) and v_invite.show_names and not coalesce(p_declined, false),
		keep_days = v_invite.keep_days,
		-- Not now(): who waited for the lock answers last, and is not skipped by a notice.
		answered_at = clock_timestamp()
	where id = v_id;
	-- What has been is left as it was.
	delete from public.move_helper_part hp
		using public.move_part p
		where hp.helper_id = v_id and p.id = hp.part_id and p.day >= v_today
			and not (hp.part_id = any (v_parts));
	insert into public.move_helper_part
			(helper_id, part_id, plan_id, household_id, day, starts_at, time_known, stays_from, stays_until)
		select v_id, p.id, v_plan_id, v_invite.household_id, p.day, p.starts_at, s.known,
			case when s.known then private.stay_time(p_stays, p.id, 'from') end,
			case when s.known then private.stay_time(p_stays, p.id, 'until') end
		from public.move_part p
		cross join lateral (
			-- Null when times never show.
			select coalesce(private.shown_from(v_invite.show_times, p.plan_id, p.day) <= v_today, false) as known
		) s
		where p.id = any (v_parts)
		on conflict (helper_id, part_id) do update set
			day = excluded.day, starts_at = excluded.starts_at, time_known = excluded.time_known,
			-- A page that did not ask, or could not, changes nothing about it.
			stays_from = case when p_stays is null or not excluded.time_known
				then move_helper_part.stays_from else excluded.stays_from end,
			stays_until = case when p_stays is null or not excluded.time_known
				then move_helper_part.stays_until else excluded.stays_until end;
end;
$$;

revoke all on function public.answer_move_invite(text, uuid, text, uuid[], boolean, text, boolean, jsonb) from public;
grant execute on function public.answer_move_invite(text, uuid, text, uuid[], boolean, text, boolean, jsonb)
	to anon, authenticated;

drop function public.save_move_helper(uuid, uuid, text, uuid[], boolean, text);
create function public.save_move_helper(
	p_listing_id uuid, p_id uuid, p_name text, p_parts uuid[], p_declined boolean, p_note text,
	p_stays jsonb default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
	v_parts uuid[] := coalesce(p_parts, '{}');
	v_plan_id uuid;
	v_id uuid;
	v_declined boolean := coalesce(p_declined, false) and cardinality(coalesce(p_parts, '{}')) = 0;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	-- Locked, so two phones cannot both take the last place.
	select mp.id into v_plan_id
	from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = v_household_id
	for no key update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	if (select count(distinct part) from unnest(v_parts) part) <> (
		select count(*) from public.move_part p where p.plan_id = v_plan_id and p.id = any (v_parts)
	) then
		raise exception 'parts_changed' using errcode = 'P0001';
	end if;

	if p_id is null then
		if (select count(*) >= 40 from public.move_helper h
			where h.plan_id = v_plan_id and h.guest_id is null)
		then
			raise exception 'too_many_helpers' using errcode = 'P0001';
		end if;
		insert into public.move_helper (household_id, plan_id, name, note, declined, created_by)
		values (
			v_household_id, v_plan_id, btrim(p_name), nullif(btrim(p_note), ''), v_declined, auth.uid()
		)
		returning id into v_id;
	else
		update public.move_helper h set
			name = btrim(p_name),
			note = nullif(btrim(p_note), ''),
			-- Another answer than the friend's own; what is only noted about them is not.
			corrected = h.corrected or (h.guest_id is not null and (
				h.declined <> v_declined
				or (select coalesce(array_agg(hp.part_id order by hp.part_id), '{}')
					from public.move_helper_part hp where hp.helper_id = h.id)
				<> (select coalesce(array_agg(distinct part order by part), '{}')
					from unnest(v_parts) part)
				or (p_stays is not null and exists (
					select 1 from public.move_helper_part hp
					where hp.helper_id = h.id and hp.part_id = any (v_parts) and (
						hp.stays_from is distinct from private.stay_time(p_stays, hp.part_id, 'from')
						or hp.stays_until is distinct from private.stay_time(p_stays, hp.part_id, 'until')
					)
				))
			)),
			declined = v_declined
		where h.id = p_id and h.plan_id = v_plan_id
		returning h.id into v_id;
		if v_id is null then
			raise exception 'not_found' using errcode = 'P0002';
		end if;
	end if;

	delete from public.move_helper_part hp
		where hp.helper_id = v_id and not (hp.part_id = any (v_parts));
	-- Said of the part as it is now.
	insert into public.move_helper_part
			(helper_id, part_id, plan_id, household_id, day, starts_at, stays_from, stays_until)
		select v_id, p.id, v_plan_id, v_household_id, p.day, p.starts_at,
			private.stay_time(p_stays, p.id, 'from'), private.stay_time(p_stays, p.id, 'until')
		from public.move_part p where p.id = any (v_parts)
		on conflict (helper_id, part_id) do update
			set day = excluded.day, starts_at = excluded.starts_at, time_known = true,
				stays_from = case when p_stays is null
					then move_helper_part.stays_from else excluded.stays_from end,
				stays_until = case when p_stays is null
					then move_helper_part.stays_until else excluded.stays_until end;
	return v_id;
end;
$$;

revoke all on function public.save_move_helper(uuid, uuid, text, uuid[], boolean, text, jsonb) from public, anon;
grant execute on function public.save_move_helper(uuid, uuid, text, uuid[], boolean, text, jsonb) to authenticated;

-- As before, plus when each can.
create or replace function public.pending_helper_answers()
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
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)), '[]')
			from public.push_subscription s where s.user_id = p.id
		),
		'plan_id', mp.id,
		'listing_id', mp.listing_id,
		'told_until', n.told_until,
		'until', answers.until,
		'answers', answers.list
	) order by p.id), '[]')
	from public.move_plan mp
	join public.profile p on p.household_id = mp.household_id
	join public.user_preferences up on up.user_id = p.id
	left join public.move_helper_notice n on n.plan_id = mp.id and n.user_id = p.id
	cross join lateral (
		select max(h.answered_at) as until, jsonb_agg(jsonb_build_object(
			'name', h.name,
			'declined', h.declined,
			'parts', (
				select coalesce(jsonb_agg(jsonb_build_object(
						'kind', pt.kind, 'name', btrim(pt.name),
						'starts_at', to_char(pt.starts_at, 'HH24:MI'), 'ends_at', to_char(pt.ends_at, 'HH24:MI'),
						'stay', private.stay_payload(hp.stays_from, hp.stays_until)
					)
					order by pt.day, pt.starts_at nulls last, pt.created_at, pt.id), '[]')
				from public.move_helper_part hp
				join public.move_part pt on pt.id = hp.part_id
				where hp.helper_id = h.id
			)
		) order by h.answered_at) as list
		from public.move_helper h
		where h.plan_id = mp.id and h.guest_id is not null
			and h.answered_at > coalesce(n.told_until, '-infinity')
	) answers
	where answers.until is not null;
$$;

-- ---------------------------------------------------------------------------
-- The member's download
-- ---------------------------------------------------------------------------

-- As in 20270101141501_invite_settings.sql, plus what is heavy and when each friend can.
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
					'move_item', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mi), v_user_id,
									array['household_id', 'plan_id'], array['assignee_id', 'done_by']
								) order by mi.list, mi.created_at, mi.id
							), '[]')
						from public.move_item mi
						where mi.plan_id = mp.id and mi.household_id = v_household_id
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
					-- What friends are asked to help with, and who comes to what.
					'move_part', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pt), v_user_id, array['household_id', 'plan_id']
								) order by pt.day, pt.starts_at nulls last, pt.created_at, pt.id
							), '[]')
						from public.move_part pt
						where pt.plan_id = mp.id and pt.household_id = v_household_id
					),
					-- What they told friends is heavy.
					'move_heavy', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(hv), v_user_id, array['household_id', 'plan_id']
								) order by hv.created_at, hv.id
							), '[]')
						from public.move_heavy hv
						where hv.plan_id = mp.id and hv.household_id = v_household_id
					),
					'move_invite', (
						select jsonb_build_object(
								'open', i.open, 'opened_at', i.opened_at, 'show_times', i.show_times,
								'show_addresses', i.show_addresses, 'addresses_to', i.addresses_to,
								'show_names', i.show_names, 'keep_days', i.keep_days
							)
						from public.move_invite i
						where i.plan_id = mp.id and i.household_id = v_household_id
					),
					'move_helper', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mh), v_user_id,
									array['household_id', 'plan_id', 'guest_id'], array['created_by']
								)
								|| jsonb_build_object(
									'parts', (
										select coalesce(jsonb_agg(hp.part_id order by hp.part_id), '[]')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
									),
									-- When they can, for those they come to only part of the time.
									'stays', (
										select coalesce(jsonb_object_agg(
												hp.part_id, private.stay_payload(hp.stays_from, hp.stays_until)
											), '{}')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
											and (hp.stays_from is not null or hp.stays_until is not null)
									)
								) order by mh.created_at, mh.id
							), '[]')
						from public.move_helper mh
						where mh.plan_id = mp.id and mh.household_id = v_household_id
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
