-- Jobs that friends take in a move (issue #412, spec 7.19): the household writes what has to be
-- done in a part, and who comes to it picks a job on the link, or is given one.
--
-- Safe to apply while the current app runs: new tables, a column that may be empty and fields
-- that it does not read.

create table public.move_job (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id(),
	plan_id uuid not null,
	part_id uuid not null,
	name text not null check (
		char_length(btrim(name)) between 1 and 60 and name !~ '[[:cntrl:]]'
		and not private.has_personnummer(name)
	),
	-- What is good to know, such as what the van needs.
	note text check (
		char_length(btrim(note)) between 1 and 200 and not private.has_personnummer(note)
	),
	needed smallint not null default 1 check (needed between 1 and 20),
	created_at timestamptz not null default now(),
	unique (id, part_id, plan_id, household_id),
	foreign key (part_id, plan_id, household_id)
		references public.move_part (id, plan_id, household_id) on delete cascade
);

comment on table public.move_job is
	'What has to be done in a part of a move, which friends can take (spec 7.19).';

create index move_job_part_idx on public.move_job (part_id, plan_id, household_id);
create index move_job_plan_idx on public.move_job (plan_id);
create index move_job_household_idx on public.move_job (household_id);

create table public.move_helper_job (
	job_id uuid not null,
	helper_id uuid not null,
	part_id uuid not null,
	plan_id uuid not null,
	household_id uuid not null default private.current_household_id(),
	created_at timestamptz not null default now(),
	primary key (job_id, helper_id),
	foreign key (job_id, part_id, plan_id, household_id)
		references public.move_job (id, part_id, plan_id, household_id) on delete cascade,
	-- Only who comes to the part, and free again when they don't any more.
	foreign key (helper_id, part_id)
		references public.move_helper_part (helper_id, part_id) on delete cascade
);

comment on table public.move_helper_job is 'Which friend does what in a move (spec 7.19).';

create index move_helper_job_job_idx on public.move_helper_job (job_id, part_id, plan_id, household_id);
create index move_helper_job_helper_idx on public.move_helper_job (helper_id, part_id);
create index move_helper_job_household_idx on public.move_helper_job (household_id);

alter table public.move_helper add column picked_at timestamptz;
comment on column public.move_helper.picked_at is
	'When they last took a job or gave one back on the link, for the notice to the members.';

alter table public.move_job enable row level security;
alter table public.move_helper_job enable row level security;
revoke all on public.move_job, public.move_helper_job from anon, authenticated;
grant select, delete on public.move_job, public.move_helper_job to authenticated;
grant insert (plan_id, part_id, name, note, needed) on public.move_job to authenticated;
grant update (name, note, needed) on public.move_job to authenticated;
grant insert (job_id, helper_id, part_id, plan_id) on public.move_helper_job to authenticated;
grant select, insert, update, delete on public.move_job, public.move_helper_job to service_role;

create policy "Members see the jobs of their household's move" on public.move_job
	for select to authenticated using (household_id = (select private.current_household_id()));
create policy "Members add jobs to their household's move" on public.move_job
	for insert to authenticated with check (household_id = (select private.current_household_id()));
create policy "Members change the jobs of their household's move" on public.move_job
	for update to authenticated using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members remove jobs of their household's move" on public.move_job
	for delete to authenticated using (household_id = (select private.current_household_id()));
create policy "Members see who does what" on public.move_helper_job
	for select to authenticated using (household_id = (select private.current_household_id()));
create policy "Members give jobs" on public.move_helper_job
	for insert to authenticated with check (household_id = (select private.current_household_id()));
create policy "Members take jobs away" on public.move_helper_job
	for delete to authenticated using (household_id = (select private.current_household_id()));

-- Whether a friend helps with a part as it is now: a yes is for its day, and who can only
-- come when the part is not on is no help with it (notThen() in src/lib/invite.ts).
create function private.helps_then(hp public.move_helper_part, p public.move_part)
returns boolean
language sql
immutable
set search_path = ''
as $$
	select hp.day = p.day
		and coalesce(hp.stays_until > p.starts_at, true)
		and coalesce(hp.stays_from < p.ends_at, true);
$$;

revoke all on function private.helps_then(public.move_helper_part, public.move_part) from public;

create function private.limit_move_jobs()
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
	if (select count(*) >= 40 from public.move_job j where j.plan_id = new.plan_id) then
		raise exception 'too_many_jobs' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.limit_move_jobs() from public;

create trigger move_job_limit
	before insert on public.move_job
	for each row execute function private.limit_move_jobs();

-- ---------------------------------------------------------------------------
-- On the link
-- ---------------------------------------------------------------------------

-- As before, plus the jobs in the parts they come to: theirs, and while the invite is open and
-- their yes is for the part's day, also those they can take.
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
				'stay', private.stay_payload(hp.stays_from, hp.stays_until),
				'jobs', (
					select coalesce(jsonb_agg(jsonb_build_object(
						'id', j.id, 'name', btrim(j.name), 'note', btrim(j.note), 'needed', j.needed,
						'mine', taken.mine, 'taken', taken.count, 'who', taken.who
					) order by j.created_at, j.id), '[]')
					from public.move_job j
					cross join lateral (
						-- Who has not said whether a new day suits them is not counted, nor named.
						select coalesce(bool_or(hj.helper_id = h.id), false) as mine,
							count(*) filter (where private.helps_then(op, p)) as count,
							coalesce(jsonb_agg(o.name order by hj.created_at, o.id) filter (
								where private.helps_then(op, p) and o.id <> h.id and i.show_names and o.named
							), '[]') as who
						from public.move_helper_job hj
						join public.move_helper_part op on op.helper_id = hj.helper_id and op.part_id = hj.part_id
						join public.move_helper o on o.id = hj.helper_id
						where hj.job_id = j.id
					) taken
					where j.part_id = p.id and (taken.mine or (i.open and private.helps_then(hp, p)))
				)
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

-- A friend takes a job (p_take), or gives it back, from the browser they answered in.
create function public.take_move_job(p_token text, p_guest uuid, p_job_id uuid, p_take boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_plan_id uuid := private.invited_plan(p_token);
	v_invite public.move_invite;
	v_helper_id uuid;
	v_job public.move_job;
	v_part public.move_part;
	v_mine boolean;
begin
	if v_plan_id is null then
		raise exception 'invite_closed' using errcode = 'P0001';
	end if;
	-- One at a time, so that the last place goes to one; and closed meanwhile is closed.
	select * into v_invite from public.move_invite i where i.plan_id = v_plan_id for update;
	if not found or not v_invite.open then
		raise exception 'invite_closed' using errcode = 'P0001';
	end if;

	select h.id into v_helper_id from public.move_helper h
	where h.plan_id = v_plan_id and h.guest_id = p_guest;
	select * into v_job from public.move_job j where j.id = p_job_id and j.plan_id = v_plan_id;
	select * into v_part from public.move_part p where p.id = v_job.part_id;
	-- Only in a part that is ahead and that they have said yes to, as it is now.
	if v_helper_id is null or v_part.id is null or v_part.day < v_today or not exists (
		select 1 from public.move_helper_part hp
		where hp.helper_id = v_helper_id and hp.part_id = v_part.id and private.helps_then(hp, v_part)
	) then
		raise exception 'job_gone' using errcode = 'P0001';
	end if;
	v_mine := exists (
		select 1 from public.move_helper_job hj
		where hj.job_id = v_job.id and hj.helper_id = v_helper_id
	);
	if v_mine = coalesce(p_take, false) then
		return;
	end if;

	if v_invite.writes_since < now() - interval '1 hour' then
		update public.move_invite set writes_since = now(), writes = 1 where plan_id = v_plan_id;
	elsif v_invite.writes >= 120 then
		raise exception 'invite_busy' using errcode = 'P0001';
	else
		update public.move_invite set writes = writes + 1 where plan_id = v_plan_id;
	end if;

	if v_mine then
		delete from public.move_helper_job hj
		where hj.job_id = v_job.id and hj.helper_id = v_helper_id;
	else
		if (
			select count(*) >= v_job.needed from public.move_helper_job hj
			join public.move_helper_part hp on hp.helper_id = hj.helper_id and hp.part_id = hj.part_id
			where hj.job_id = v_job.id and private.helps_then(hp, v_part)
		) then
			raise exception 'job_full' using errcode = 'P0001';
		end if;
		insert into public.move_helper_job (job_id, helper_id, part_id, plan_id, household_id)
		values (v_job.id, v_helper_id, v_part.id, v_plan_id, v_invite.household_id);
	end if;
	-- Not now(): who waited for the lock is not skipped by a notice.
	update public.move_helper set picked_at = clock_timestamp() where id = v_helper_id;
end;
$$;

revoke all on function public.take_move_job(text, uuid, uuid, boolean) from public;
grant execute on function public.take_move_job(text, uuid, uuid, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- For the members
-- ---------------------------------------------------------------------------

-- As before, but who was given a job before they answered keeps it.
create or replace function public.merge_move_helpers(p_answer uuid, p_added uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_added public.move_helper;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	-- What they were given is theirs still, in the parts they come to.
	insert into public.move_helper_job (job_id, helper_id, part_id, plan_id, household_id)
		select hj.job_id, hp.helper_id, hj.part_id, hj.plan_id, hj.household_id
		from public.move_helper_job hj
		join public.move_helper added on added.id = hj.helper_id and added.guest_id is null
		join public.move_helper a on a.id = p_answer and a.plan_id = added.plan_id and a.guest_id is not null
		join public.move_helper_part hp on hp.helper_id = a.id and hp.part_id = hj.part_id
		where hj.helper_id = p_added and hj.household_id = private.current_household_id()
		on conflict do nothing;
	delete from public.move_helper h
	where h.id = p_added and h.guest_id is null
		and h.household_id = private.current_household_id()
		and exists (
			select 1 from public.move_helper a
			where a.id = p_answer and a.plan_id = h.plan_id and a.guest_id is not null
		)
	returning * into v_added;
	if v_added.id is null then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	update public.move_helper set note = left(concat_ws(' ', note, v_added.note), 200)
	where id = p_answer and v_added.note is not null;
end;
$$;

-- As before, plus the jobs, and who has only changed those since the last notice.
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
		select max(greatest(h.answered_at, h.picked_at)) as until, jsonb_agg(jsonb_build_object(
			'name', h.name,
			'declined', h.declined,
			'jobs_only', h.answered_at <= coalesce(n.told_until, '-infinity'),
			'jobs', (
				select coalesce(jsonb_agg(btrim(j.name) order by j.created_at, j.id), '[]')
				from public.move_helper_job hj join public.move_job j on j.id = hj.job_id
				where hj.helper_id = h.id
			),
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
			and greatest(h.answered_at, h.picked_at) > coalesce(n.told_until, '-infinity')
	) answers
	where answers.until is not null;
$$;

-- ---------------------------------------------------------------------------
-- The member's download
-- ---------------------------------------------------------------------------

-- As in 20270101143817_give_tasks.sql, plus the jobs and who does them.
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
									array['household_id', 'plan_id'], array['assignee_id', 'home_of', 'called_by', 'done_by']
								) order by mt.due_on, mt.id
							), '[]')
						from public.move_task mt
						where mt.plan_id = mp.id and mt.household_id = v_household_id
					),
					'move_contact', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mk), v_user_id, array['household_id', 'plan_id']
								) order by mk.created_at, mk.id
							), '[]')
						from public.move_contact mk
						where mk.plan_id = mp.id and mk.household_id = v_household_id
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
					'move_job', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(j), v_user_id, array['household_id', 'plan_id']
								) order by j.created_at, j.id
							), '[]')
						from public.move_job j
						where j.plan_id = mp.id and j.household_id = v_household_id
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
									'jobs', (
										select coalesce(jsonb_agg(hj.job_id order by hj.created_at, hj.job_id), '[]')
										from public.move_helper_job hj
										where hj.helper_id = mh.id and hj.household_id = v_household_id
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
