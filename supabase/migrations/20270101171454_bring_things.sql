-- What friends bring to a move (issue #455, spec 7.19): cars and tools the household asks for,
-- things on the list "To buy" that someone can bring instead, and what they want to eat.
--
-- Safe to apply while the current app runs: columns with defaults and fields it does not read.

alter table public.move_invite
	-- What the household asks who comes about. An empty list asks for nothing.
	add column asks text[] not null default array['car', 'van', 'trailer'] check (
		asks <@ array['car', 'van', 'trailer', 'hand_truck', 'straps', 'blankets', 'drill', 'cleaning'] and cardinality(asks) <= 8
	),
	-- Null asks nothing about food.
	add column food_question text check (
		char_length(btrim(food_question)) between 1 and 120 and food_question !~ '[[:cntrl:]]'
		and not private.has_personnummer(food_question)
	);

alter table public.move_helper
	add column brings text[] not null default '{}' check (
		brings <@ array['car', 'van', 'trailer', 'hand_truck', 'straps', 'blankets', 'drill', 'cleaning'] and cardinality(brings) <= 8
	),
	add column brings_own text check (
		char_length(btrim(brings_own)) between 1 and 60 and brings_own !~ '[[:cntrl:]]'
		and not private.has_personnummer(brings_own)
	),
	-- What they want to eat, empty when they want nothing and null when they have not said.
	-- Allergies are never asked for.
	add column food text check (
		char_length(btrim(food)) <= 100 and food !~ '[[:cntrl:]]'
		and not private.has_personnummer(food)
	),
	add column brought_at timestamptz;
comment on column public.move_helper.brought_at is
	'When they last changed what they bring or eat on the link, for the notice to the members.';

alter table public.move_item
	-- A friend can bring it, so it shows on the link.
	add column from_friends boolean not null default false,
	add column brought_by uuid,
	add constraint move_item_brought_by_fkey foreign key (brought_by, plan_id, household_id)
		references public.move_helper (id, plan_id, household_id) on delete set null (brought_by);

create index move_item_brought_by_idx on public.move_item (brought_by, plan_id, household_id);

grant select (asks, food_question) on public.move_invite to authenticated;
grant select (brings, brings_own, food), update (brings, brings_own, food)
	on public.move_helper to authenticated;
grant insert (from_friends), update (from_friends, brought_by) on public.move_item to authenticated;

-- As in 20270101131909_furniture_choice.sql, plus what friends can bring.
create or replace function private.check_move_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if new.assignee_id is not null and not exists (
		select 1 from public.profile p
		where p.id = new.assignee_id and p.household_id = new.household_id
	) then
		raise exception 'move_member_not_in_household' using errcode = 'P0001';
	end if;
	if tg_op = 'UPDATE' and new.furniture_id is not null then
		if new.name is distinct from old.name then
			new.name := coalesce(
				(select f.name from public.furniture f where f.id = new.furniture_id), new.name
			);
		end if;
		if new.list = 'part' then
			new.how := coalesce(new.how, old.how);
		end if;
	end if;
	if tg_op = 'UPDATE' and new.done_at is distinct from old.done_at then
		if old.done_at is not null and new.done_at is not null then
			new.done_at := old.done_at;
		elsif new.done_at is null then
			new.done_by := null;
		else
			-- A phone's clock can be wrong; no tick is from the future.
			new.done_at := least(new.done_at, now());
			new.done_by := auth.uid();
		end if;
	end if;
	-- Only what is to be bought can be lent instead.
	new.from_friends := new.from_friends and new.list = 'buy';
	if not new.from_friends then
		new.brought_by := null;
	end if;
	return new;
end;
$$;

-- Who does not come any more brings nothing: it is on the list again. When all is saved, as an
-- answer takes parts away before it adds others.
create function private.release_brought()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_id uuid;
begin
	if tg_table_name = 'move_helper' then
		v_id := new.id;
	else
		v_id := old.helper_id;
	end if;
	if exists (
		select 1 from public.move_helper h
		where h.id = v_id and not h.declined
			and exists (select 1 from public.move_helper_part hp where hp.helper_id = h.id)
	) then
		return null;
	end if;
	update public.move_item set brought_by = null where brought_by = v_id;
	update public.move_helper set brings = '{}', brings_own = null, food = null
		where id = v_id and (brings <> '{}' or brings_own is not null or food is not null);
	return null;
end;
$$;

revoke all on function private.release_brought() from public;

create constraint trigger move_helper_part_brought
	after delete on public.move_helper_part
	deferrable initially deferred
	for each row execute function private.release_brought();
create constraint trigger move_helper_brought
	after update of declined on public.move_helper
	deferrable initially deferred
	for each row when (new.declined) execute function private.release_brought();

-- ---------------------------------------------------------------------------
-- On the link
-- ---------------------------------------------------------------------------

-- As before, plus what the household asks for and what they bring.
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
		-- Once the invite is closed only what is theirs.
		'bring', jsonb_build_object(
			'asks', case when i.open then to_jsonb(i.asks) else '[]' end,
			-- They have answered this, also when they bring nothing.
			'said', h.brought_at is not null,
			'things', to_jsonb(h.brings),
			'own', btrim(h.brings_own),
			'food_question', btrim(i.food_question),
			'food', btrim(h.food),
			'items', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'id', it.id, 'name', btrim(it.name), 'quantity', it.quantity,
					'mine', it.brought_by is not distinct from h.id,
					'taken', it.brought_by is not null,
					'who', case when i.show_names and o.named and o.id <> h.id then o.name end
				) order by it.created_at, it.id), '[]')
				from public.move_item it
				left join public.move_helper o on o.id = it.brought_by
				where it.plan_id = h.plan_id and it.from_friends
					and (it.brought_by = h.id or (i.open and it.done_at is null))
			)
		),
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

-- Who may say what they bring: a friend who comes to a part that is ahead, while the invite is
-- open. Locks the invite, so that two at once come one at a time, and counts the write.
create function private.bringing_helper(p_token text, p_guest uuid)
returns public.move_helper
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan_id uuid := private.invited_plan(p_token);
	v_invite public.move_invite;
	v_helper public.move_helper;
begin
	select * into v_invite from public.move_invite i where i.plan_id = v_plan_id for update;
	if not found or not v_invite.open then
		raise exception 'invite_closed' using errcode = 'P0001';
	end if;
	select * into v_helper from public.move_helper h
	where h.plan_id = v_plan_id and h.guest_id = p_guest and not h.declined and exists (
		select 1 from public.move_helper_part hp
		join public.move_part p on p.id = hp.part_id
		where hp.helper_id = h.id and p.day >= (now() at time zone 'Europe/Stockholm')::date
	);
	if not found then
		raise exception 'not_coming' using errcode = 'P0001';
	end if;
	if v_invite.writes_since < now() - interval '1 hour' then
		update public.move_invite set writes_since = now(), writes = 1 where plan_id = v_plan_id;
	elsif v_invite.writes >= 120 then
		raise exception 'invite_busy' using errcode = 'P0001';
	else
		update public.move_invite set writes = writes + 1 where plan_id = v_plan_id;
	end if;
	return v_helper;
end;
$$;

revoke all on function private.bringing_helper(text, uuid) from public;

-- Cars, tools, things from the list and food, all at once as the form has them. `p_take` and
-- `p_leave` are only what was changed on it: a member may have written something down meanwhile.
create function public.save_move_brings(
	p_token text, p_guest uuid, p_things text[], p_own text, p_food text,
	p_take uuid[] default '{}', p_leave uuid[] default '{}'
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_helper public.move_helper := private.bringing_helper(p_token, p_guest);
begin
	-- Locked, so that a thing goes to one, also when a member writes it down at the same time.
	perform 1 from public.move_item it
		where it.plan_id = v_helper.plan_id and it.id = any (p_take || p_leave)
		order by it.id for update;
	if (select count(distinct one) from unnest(p_take) one) <> (
		select count(*) from public.move_item it
		where it.plan_id = v_helper.plan_id and it.id = any (p_take) and it.from_friends
			and (it.brought_by = v_helper.id or (it.brought_by is null and it.done_at is null))
	) then
		raise exception 'item_taken' using errcode = 'P0001';
	end if;
	update public.move_item set brought_by = null
		where plan_id = v_helper.plan_id and id = any (p_leave) and brought_by = v_helper.id;
	update public.move_item set brought_by = v_helper.id
		where plan_id = v_helper.plan_id and id = any (p_take) and brought_by is null;
	update public.move_helper h set
		brings = (select coalesce(array_agg(distinct one), '{}') from unnest(p_things) one),
		brings_own = nullif(btrim(p_own), ''),
		-- A page from before the question was taken away changes nothing about it.
		food = case when exists (
			select 1 from public.move_invite i where i.plan_id = h.plan_id and i.food_question is not null
		) then btrim(p_food) else h.food end,
		brought_at = clock_timestamp()
	where h.id = v_helper.id;
end;
$$;

revoke all on function public.save_move_brings(text, uuid, text[], text, text, uuid[], uuid[]) from public;
grant execute on function public.save_move_brings(text, uuid, text[], text, text, uuid[], uuid[])
	to anon, authenticated;

-- ---------------------------------------------------------------------------
-- For the members
-- ---------------------------------------------------------------------------

-- What is asked for, which can be chosen before the invite is opened. `p_again` takes away
-- the answers about food, as they were to another question.
create function public.set_move_asks(
	p_listing_id uuid, p_asks text[], p_food_question text, p_again boolean default false
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan public.move_plan;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	select * into v_plan from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = private.current_household_id();
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	insert into public.move_invite (plan_id, household_id, asks, food_question)
	values (v_plan.id, v_plan.household_id, coalesce(p_asks, '{}'), nullif(btrim(p_food_question), ''))
	on conflict (plan_id) do update set asks = excluded.asks, food_question = excluded.food_question;
	if p_again then
		update public.move_helper set food = null where plan_id = v_plan.id and food is not null;
	end if;
end;
$$;

revoke all on function public.set_move_asks(uuid, text[], text, boolean) from public, anon;
grant execute on function public.set_move_asks(uuid, text[], text, boolean) to authenticated;

-- As before, plus what they were written down to bring.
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
	update public.move_item it set brought_by = p_answer
		from public.move_helper added, public.move_helper a
		where it.brought_by = p_added and it.household_id = private.current_household_id()
			and added.id = p_added and added.guest_id is null
			and a.id = p_answer and a.plan_id = added.plan_id and a.guest_id is not null
			and not a.declined;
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
	-- What they have said themselves since counts before what was written down for them.
	update public.move_helper h set
		brings = (
			select coalesce(array_agg(distinct one), '{}') from unnest(h.brings || v_added.brings) one
		),
		brings_own = coalesce(h.brings_own, v_added.brings_own),
		food = coalesce(h.food, v_added.food)
	where h.id = p_answer and not h.declined;
end;
$$;

-- As before, plus what they bring, and who has only changed that since the last notice.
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
		select max(greatest(h.answered_at, h.picked_at, h.brought_at)) as until, jsonb_agg(jsonb_build_object(
			'name', h.name,
			'declined', h.declined,
			'jobs_only', h.answered_at <= coalesce(n.told_until, '-infinity'),
			'jobs_new', coalesce(h.picked_at > coalesce(n.told_until, '-infinity'), false),
			'bring_new', coalesce(h.brought_at > coalesce(n.told_until, '-infinity'), false),
			'things', to_jsonb(h.brings),
			'own', btrim(h.brings_own),
			'items', (
				select coalesce(jsonb_agg(btrim(it.name) order by it.created_at, it.id), '[]')
				from public.move_item it where it.brought_by = h.id
			),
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
			and greatest(h.answered_at, h.picked_at, h.brought_at) > coalesce(n.told_until, '-infinity')
	) answers
	where answers.until is not null;
$$;

-- ---------------------------------------------------------------------------
-- The member's download
-- ---------------------------------------------------------------------------

-- As in 20270101170112_move_jobs.sql, plus what is asked for; what each brings comes with the rows.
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
								'show_names', i.show_names, 'keep_days', i.keep_days, 'asks', i.asks,
								'food_question', i.food_question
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
