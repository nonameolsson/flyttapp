-- Messages to friends who help with a move (issue #420, spec 7.19): a yes is for the day it was
-- given for, and the members get one notice the evening before, when friends are to be reminded.
--
-- Safe to apply while the current app runs: it counts a friend again once they have said yes to
-- the new day, and does not know of the new function and table.

-- As before, but who said yes to another day is not counted, nor named, until they say it again.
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
				'coming', (select count(*) from public.move_helper_part hp where hp.part_id = p.id and hp.day = p.day),
				'who', (
					select coalesce(jsonb_agg(h.name order by h.answered_at, h.id), '[]')
					from public.move_helper_part hp
					join public.move_helper h on h.id = hp.helper_id
					where hp.part_id = p.id and hp.day = p.day and i.show_names and h.named
				),
				-- Nobody's in particular. Not while the times are hidden, which they would give away.
				'stays', case
					when coalesce(private.shown_from(i.show_times, p.plan_id, p.day) <= p_on, false)
					then (
						select coalesce(jsonb_agg(private.stay_payload(hp.stays_from, hp.stays_until)
							order by hp.stays_from nulls first, hp.stays_until nulls last), '[]')
						from public.move_helper_part hp
						where hp.part_id = p.id and hp.day = p.day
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

-- ---------------------------------------------------------------------------
-- The evening before
-- ---------------------------------------------------------------------------

-- The day of the move that each member was last told to remind the friends of.
create table public.move_eve_notice (
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	day date not null,
	primary key (plan_id, user_id)
);

comment on table public.move_eve_notice is
	'Which members have been told, the evening before, to remind the friends (spec 7.19). Server only.';

create index move_eve_notice_user_id_idx on public.move_eve_notice (user_id);
alter table public.move_eve_notice enable row level security;
revoke all on public.move_eve_notice from anon, authenticated;
grant select, insert, update, delete on public.move_eve_notice to service_role;

-- One entry per member whose friends help tomorrow, from five in the afternoon. Read from the
-- parts as they are now, so a day that was moved or taken away tells nobody.
create function public.pending_move_eves(p_now timestamptz default now())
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
		'told', n.day,
		'day', local.tomorrow,
		'coming', friends.coming,
		'unsaid', friends.unsaid
	) order by p.id), '[]')
	from public.move_invite i
	join public.move_plan mp on mp.id = i.plan_id
	join public.profile p on p.household_id = mp.household_id
	join public.user_preferences up on up.user_id = p.id
	left join public.move_eve_notice n on n.plan_id = mp.id and n.user_id = p.id
	cross join lateral (
		select (p_now at time zone 'Europe/Stockholm')::date + 1 as tomorrow,
			(p_now at time zone 'Europe/Stockholm')::time as clock
	) local
	cross join lateral (
		-- A yes was for its day. Who said it to another one has not said whether this one suits.
		select count(distinct hp.helper_id) filter (where hp.day = pt.day) as coming,
			count(distinct hp.helper_id) filter (where hp.day <> pt.day) as unsaid
		from public.move_part pt
		join public.move_helper_part hp on hp.part_id = pt.id
		where pt.plan_id = mp.id and pt.day = local.tomorrow
	) friends
	where i.open and local.clock >= '17:00' and friends.coming + friends.unsaid > 0
		and n.day is distinct from local.tomorrow
		and (
			select st.status from public.listing_status st
			where st.listing_id = mp.listing_id
			order by st.changed_at desc, st.id desc
			limit 1
		) = 'signed';
$$;

revoke all on function public.pending_move_eves(timestamptz) from public, anon, authenticated;
grant execute on function public.pending_move_eves(timestamptz) to service_role;
