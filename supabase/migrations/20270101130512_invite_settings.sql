-- What the invite to friends shows, and when (issue #453, spec 7.19): the household chooses
-- for times, street addresses and names, and a choice can be to show something some days
-- before the move. Nothing changes a row when that day comes: what shows is worked out from
-- the days each time the page is asked for, so it follows a move that is put off.
--
-- Safe to apply while the current app runs: new columns have defaults that show what the page
-- shows today, the functions it calls take the same arguments, and it does not read the new
-- fields.

alter table public.move_invite
	-- 'now', this many days before, or 'never'.
	add column show_times text not null default 'now'
		check (show_times in ('now', '14', '7', '3', '1', 'never')),
	add column show_addresses text not null default '7'
		check (show_addresses in ('now', '14', '7', '3', '1', 'never')),
	add column addresses_to text not null default 'coming'
		check (addresses_to in ('coming', 'everyone')),
	add column show_names boolean not null default false,
	-- How long names and answers are kept after the last part.
	add column keep_days smallint not null default 14 check (keep_days in (3, 14, 30)),
	-- The members are told when addresses appear by themselves, not when they chose it just now.
	add column settings_at timestamptz not null default now();

alter table public.move_part
	add column street text check (
		char_length(btrim(street)) between 1 and 100 and street !~ '[[:cntrl:]]'
		and not private.has_personnummer(street)
	),
	add column parking text check (
		char_length(btrim(parking)) between 1 and 120 and parking !~ '[[:cntrl:]]'
		and not private.has_personnummer(parking)
	);

alter table public.move_helper
	-- The friend answered on a page that said that others see their name, or has agreed to it since.
	add column named boolean not null default false,
	-- What the page promised when they answered.
	add column keep_days smallint not null default 14;

alter table public.move_helper_part
	-- False when they said yes before the page showed a time.
	add column time_known boolean not null default true;

comment on column public.move_part.street is
	'The street address, shown to friends only as the invite''s settings say (spec 7.19).';

grant insert (street, parking), update (street, parking) on public.move_part to authenticated;
grant select (show_times, show_addresses, addresses_to, show_names, keep_days)
	on public.move_invite to authenticated;
grant select (named, keep_days) on public.move_helper to authenticated;

-- Which members have been told that the addresses are shown, and from which day they were.
create table public.move_address_notice (
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	shown_on date not null,
	primary key (plan_id, user_id)
);

comment on table public.move_address_notice is
	'Which members know that friends can see the addresses (spec 7.19). Server only.';

create index move_address_notice_user_id_idx on public.move_address_notice (user_id);
alter table public.move_address_notice enable row level security;
revoke all on public.move_address_notice from anon, authenticated;
grant select, insert, update, delete on public.move_address_notice to service_role;

-- ---------------------------------------------------------------------------
-- What shows, and from when
-- ---------------------------------------------------------------------------

-- The day from which something about a part shows; null for never. Counted from the day the
-- carrying starts, so that both homes' addresses come at once, or from the part when it is before.
create function private.shown_from(p_choice text, p_plan_id uuid, p_day date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
	select case p_choice
		when 'now' then '-infinity'::date
		when 'never' then null
		else least(p_day, (
			select min(p.day) from public.move_part p
			where p.plan_id = p_plan_id and p.kind in ('out', 'trip', 'in')
		)) - p_choice::integer
	end;
$$;

revoke all on function private.shown_from(text, uuid, date) from public;

-- A part as a friend sees it on a day. p_coming: to someone who has said yes to it.
-- What does not show yet is left out, with the day it will.
drop function private.invite_payload(uuid);
drop function private.move_part_payload(public.move_part) cascade;
create function private.move_part_payload(p public.move_part, p_on date, p_coming boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'id', p.id,
		'kind', p.kind,
		'name', btrim(p.name),
		'day', p.day,
		'starts_at', case when times.show then to_char(p.starts_at, 'HH24:MI') end,
		'ends_at', case when times.show then to_char(p.ends_at, 'HH24:MI') end,
		-- Only when there is a time that does not show yet.
		'times_from', case when p.starts_at is not null and not times.show then times.day end,
		-- There is one, and it never will: they get it from who asked them.
		'time_unsaid', p.starts_at is not null and times.day is null,
		'town', btrim(p.town),
		'floor', p.floor,
		'lift', p.lift,
		'needed', p.needed,
		-- A trip has two: where it starts and where it ends.
		'addresses', case when addresses.show then coalesce(places.list, '[]') else '[]' end,
		-- Only when there is an address that this reader will see, or would if they came.
		'addresses_from', case
			when places.list is not null and not addresses.show and addresses.day > p_on
			then addresses.day end,
		'addresses_if_coming',
			places.list is not null and not addresses.show and addresses.day is not null
				and not addresses.reader
	) || case when p.kind = 'trip' then jsonb_build_object(
		'from', btrim(route_out.town), 'to', btrim(route_in.town)
	) else '{}' end
	from (select
			coalesce((select i.show_times from public.move_invite i where i.plan_id = p.plan_id), 'now') as times,
			coalesce((select i.show_addresses from public.move_invite i where i.plan_id = p.plan_id), '7') as addresses,
			coalesce((select i.addresses_to from public.move_invite i where i.plan_id = p.plan_id), 'coming') as addresses_to
		) choice
	cross join lateral (
		select f.day, coalesce(f.day <= p_on, false) as show
		from (select private.shown_from(choice.times, p.plan_id, p.day) as day) f
	) times
	cross join lateral (
		select f.day, r.reader, coalesce(f.day <= p_on, false) and r.reader as show
		from (select private.shown_from(choice.addresses, p.plan_id, p.day) as day) f
		cross join (select p_coming or choice.addresses_to = 'everyone' as reader) r
	) addresses
	left join lateral (
		select o.town, o.street, o.parking from public.move_part o
		where p.kind = 'trip' and o.plan_id = p.plan_id and o.kind = 'out'
		order by (o.town is null), o.day, o.starts_at nulls last, o.created_at, o.id limit 1
	) route_out on true
	left join lateral (
		select o.town, o.street, o.parking from public.move_part o
		where p.kind = 'trip' and o.plan_id = p.plan_id and o.kind = 'in'
		order by (o.town is null), o.day, o.starts_at nulls last, o.created_at, o.id limit 1
	) route_in on true
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'street', btrim(x.street), 'town', btrim(x.town), 'parking', btrim(x.parking)
		) order by x.at) as list
		from (values
			(1, case when p.kind = 'trip' then route_out.street else p.street end,
				case when p.kind = 'trip' then route_out.town else p.town end,
				case when p.kind = 'trip' then route_out.parking else p.parking end),
			(2, route_in.street, route_in.town, route_in.parking)
		) as x (at, street, town, parking)
		where x.street is not null
	) places;
$$;

revoke all on function private.move_part_payload(public.move_part, date, boolean) from public;

-- The parts as friends see them on a day: how many come, and by name only those who agreed.
-- p_any: also while the invite is closed, for the household's own look at it.
create function private.invite_payload(p_plan_id uuid, p_on date, p_coming boolean, p_any boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'names', i.show_names,
		'keep_days', i.keep_days,
		'parts', (
			select coalesce(jsonb_agg(private.move_part_payload(p, p_on, p_coming) || jsonb_build_object(
				'coming', (select count(*) from public.move_helper_part hp where hp.part_id = p.id),
				'who', (
					select coalesce(jsonb_agg(h.name order by h.answered_at, h.id), '[]')
					from public.move_helper_part hp
					join public.move_helper h on h.id = hp.helper_id
					where hp.part_id = p.id and i.show_names and h.named
				)
			) order by p.day, p.starts_at nulls last, p.created_at, p.id), '[]')
			from public.move_part p
			where p.plan_id = p_plan_id
		)
	)
	from (
		select mi.show_names, mi.keep_days from public.move_invite mi
		where mi.plan_id = p_plan_id and (mi.open or p_any)
		union all
		-- No choice has been made yet.
		select false, 14::smallint
		where p_any and not exists (select 1 from public.move_invite mi where mi.plan_id = p_plan_id)
	) i;
$$;

revoke all on function private.invite_payload(uuid, date, boolean, boolean) from public;

-- As in 20270101123519_invite_friends.sql, but for what shows today.
create or replace function public.shared_helper_page(
	p_token text, p_log boolean default true, p_listing_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_link public.helper_link;
begin
	if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
		return null;
	end if;

	select * into v_link
	from public.helper_link
	where token = p_token and revoked_at is null and expires_at > now();
	if not found or (p_listing_id is not null and not exists (
		select 1 from public.move_plan mp
		where mp.id = v_link.plan_id and mp.listing_id = p_listing_id
	)) then
		return null;
	end if;

	if p_log and private.current_household_id() is distinct from v_link.household_id then
		insert into public.helper_link_view (helper_link_id, household_id)
		values (v_link.id, v_link.household_id);
	end if;

	return private.helper_payload(v_link.plan_id)
		|| jsonb_build_object(
			'language', v_link.language,
			'invite', private.invite_payload(
				v_link.plan_id, (now() at time zone 'Europe/Stockholm')::date, false
			),
			-- It has been open, so that the page can say that it no longer is.
			'invite_closed', exists (
				select 1 from public.move_invite i
				where i.plan_id = v_link.plan_id and not i.open and i.opened_at is not null
			)
		);
end;
$$;

-- The household's own look at the invite: as it is today, or on a later day (p_on), to
-- someone who just looks or who has said yes to all of it.
create function public.preview_move_invite(p_listing_id uuid, p_on date, p_coming boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select private.invite_payload(mp.id, p_on, coalesce(p_coming, false), true)
	from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = private.current_household_id();
$$;

revoke all on function public.preview_move_invite(uuid, date, boolean) from public, anon;
grant execute on function public.preview_move_invite(uuid, date, boolean) to authenticated;

-- What the invite shows, which can be chosen before it is opened.
create function public.set_move_invite(
	p_listing_id uuid, p_times text, p_addresses text, p_addresses_to text, p_names boolean,
	p_keep_days integer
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
	insert into public.move_invite as i (
		plan_id, household_id, show_times, show_addresses, addresses_to, show_names, keep_days
	)
	values (
		v_plan.id, v_plan.household_id, p_times, p_addresses, p_addresses_to, p_names, p_keep_days
	)
	on conflict (plan_id) do update set
		show_times = excluded.show_times,
		show_addresses = excluded.show_addresses,
		addresses_to = excluded.addresses_to,
		show_names = excluded.show_names,
		keep_days = excluded.keep_days,
		settings_at = case when i.show_addresses = excluded.show_addresses then i.settings_at else now() end;
end;
$$;

revoke all on function public.set_move_invite(uuid, text, text, text, boolean, integer) from public, anon;
grant execute on function public.set_move_invite(uuid, text, text, text, boolean, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- The friend's side
-- ---------------------------------------------------------------------------

-- As in 20270101123519_invite_friends.sql, plus what shows today to who is coming, whether
-- others see the name, and how long it is kept. Once the invite is closed, who said yes still
-- sees what the settings give those who are coming.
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
					) end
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
drop function public.answer_move_invite(text, uuid, text, uuid[], boolean, text);
create function public.answer_move_invite(
	p_token text, p_guest uuid, p_name text, p_parts uuid[], p_declined boolean, p_note text,
	p_named boolean default false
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
			(helper_id, part_id, plan_id, household_id, day, starts_at, time_known)
		select v_id, p.id, v_plan_id, v_invite.household_id, p.day, p.starts_at,
			-- Null when times never show.
			coalesce(private.shown_from(v_invite.show_times, p.plan_id, p.day) <= v_today, false)
		from public.move_part p where p.id = any (v_parts)
		on conflict (helper_id, part_id) do update
			set day = excluded.day, starts_at = excluded.starts_at, time_known = excluded.time_known;
end;
$$;

revoke all on function public.answer_move_invite(text, uuid, text, uuid[], boolean, text, boolean) from public;
grant execute on function public.answer_move_invite(text, uuid, text, uuid[], boolean, text, boolean)
	to anon, authenticated;

-- Whether others with the link see this friend's name, which is theirs to say: who answered
-- while the page only counted people stays a number until they agree.
create function public.name_move_helper(p_token text, p_guest uuid, p_named boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
	-- It counts as an answer, as far as the limit goes.
	update public.move_invite i set
		writes = case when i.writes_since < now() - interval '1 hour' then 1 else i.writes + 1 end,
		writes_since = case when i.writes_since < now() - interval '1 hour' then now() else i.writes_since end
	where i.plan_id = private.invited_plan(p_token)
		and (i.writes < 120 or i.writes_since < now() - interval '1 hour');
	if not found then
		raise exception 'invite_closed' using errcode = 'P0001';
	end if;
	update public.move_helper h set named = coalesce(p_named, false)
	where h.plan_id = private.invited_plan(p_token) and h.guest_id = p_guest and not h.declined;
end;
$$;

revoke all on function public.name_move_helper(text, uuid, boolean) from public;
grant execute on function public.name_move_helper(text, uuid, boolean) to anon, authenticated;

-- A member knows the times, so they are known to whom they write down.
create or replace function public.save_move_helper(
	p_listing_id uuid, p_id uuid, p_name text, p_parts uuid[], p_declined boolean, p_note text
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
	insert into public.move_helper_part (helper_id, part_id, plan_id, household_id, day, starts_at)
		select v_id, p.id, v_plan_id, v_household_id, p.day, p.starts_at
		from public.move_part p where p.id = any (v_parts)
		on conflict (helper_id, part_id) do update
			set day = excluded.day, starts_at = excluded.starts_at, time_known = true;
	return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- The hourly run
-- ---------------------------------------------------------------------------

-- One entry per member and move whose addresses friends can see since a day that has come by
-- itself. Not when a member has just chosen or opened it so, nor once the move has started.
create function public.pending_address_notices()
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
		'told', n.shown_on,
		'shown_on', shown.day,
		'to', i.addresses_to
	) order by p.id), '[]')
	from public.move_invite i
	join public.move_plan mp on mp.id = i.plan_id
	join public.profile p on p.household_id = mp.household_id
	join public.user_preferences up on up.user_id = p.id
	left join public.move_address_notice n on n.plan_id = mp.id and n.user_id = p.id
	cross join lateral (select (now() at time zone 'Europe/Stockholm')::date as today) local
	cross join lateral (
		-- The newest of the days that have come: a part before the move may have its own.
		select max(f.day) as day
		from public.move_part pt
		cross join lateral (select private.shown_from(i.show_addresses, pt.plan_id, pt.day) as day) f
		where pt.plan_id = mp.id and pt.street is not null and pt.day > local.today
			and f.day <= local.today
	) shown
	where i.open and i.show_addresses not in ('now', 'never')
		and shown.day > (greatest(i.settings_at, i.opened_at) at time zone 'Europe/Stockholm')::date
		and shown.day is distinct from n.shown_on;
$$;

revoke all on function public.pending_address_notices() from public, anon, authenticated;
grant execute on function public.pending_address_notices() to service_role;

-- As in 20270101123519_invite_friends.sql, but for as long as the household has chosen, and
-- never longer than the page said to a friend who answered. Returns how many were deleted.
create or replace function public.prune_move_helpers()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_count integer;
begin
	with ended as (
		select mp.id, coalesce(
			(select max(p.day) from public.move_part p where p.plan_id = mp.id), mp.move_in_on
		) as last, i.keep_days
		from public.move_plan mp
		join public.move_invite i on i.plan_id = mp.id
	), closed as (
		update public.move_invite i set open = false
		from ended e where e.id = i.plan_id and i.open and e.last < v_today - e.keep_days
	), told as (
		delete from public.move_helper_notice n
		using ended e where e.id = n.plan_id and e.last < v_today - e.keep_days
	)
	delete from public.move_helper h
	using public.move_plan mp
	where mp.id = h.plan_id and coalesce(
		(select max(p.day) from public.move_part p where p.plan_id = mp.id), mp.move_in_on
	) < v_today - coalesce((
		select case when h.guest_id is null then i.keep_days else least(i.keep_days, h.keep_days) end
		from public.move_invite i where i.plan_id = mp.id
	), 14);
	get diagnostics v_count = row_count;
	return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- The member's download
-- ---------------------------------------------------------------------------

-- As in 20270101123519_invite_friends.sql, plus the invite's settings.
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

