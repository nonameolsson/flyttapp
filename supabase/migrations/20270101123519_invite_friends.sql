-- An invite for friends who help with the move (issue #452, spec 7.19): the helpers' link
-- (20270101063301_helper_link.sql) also says when help is needed, and takes answers from
-- people without an account.
--
-- Safe to apply while the current app runs: new tables and functions, and replaced ones with
-- the same signatures. The helpers' page gets one more field, which the current app does not read.

-- ---------------------------------------------------------------------------
-- The parts of a move, the invite and the people
-- ---------------------------------------------------------------------------

create table public.move_part (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id(),
	plan_id uuid not null,
	kind text not null check (kind in ('out', 'trip', 'in', 'clean', 'other')),
	-- The household's own words; null shows the kind's, in the reader's language.
	name text check (
		char_length(btrim(name)) between 1 and 60 and name !~ '[[:cntrl:]]'
		and not private.has_personnummer(name)
	),
	day date not null,
	starts_at time(0),
	ends_at time(0),
	-- The town only: a street address is never shown without a choice of its own (issue #453).
	town text check (
		char_length(btrim(town)) between 1 and 60 and town !~ '[[:cntrl:]]'
		and not private.has_personnummer(town)
	),
	floor smallint check (floor between -5 and 60),
	-- Null when nobody has said.
	lift boolean,
	-- How many friends it takes.
	needed smallint check (needed between 1 and 20),
	created_at timestamptz not null default now(),
	check (kind <> 'other' or name is not null),
	check (ends_at is null or (starts_at is not null and ends_at > starts_at)),
	unique (id, plan_id, household_id),
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade
);

comment on table public.move_part is
	'What a household needs help with in a move, and when (spec 7.19).';

create index move_part_plan_id_idx on public.move_part (plan_id, household_id);
create index move_part_household_id_idx on public.move_part (household_id);

create table public.move_invite (
	plan_id uuid primary key,
	household_id uuid not null,
	-- Closed until a member opens it, and it can be closed again with the answers kept.
	open boolean not null default false,
	opened_at timestamptz,
	-- How many answers have been written since when: see public.answer_move_invite().
	writes_since timestamptz not null default now(),
	writes smallint not null default 0,
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade
);

comment on table public.move_invite is
	'Whether the helpers'' links of a move also ask who can come (spec 7.19).';

create index move_invite_household_id_idx on public.move_invite (household_id);

create table public.move_helper (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null,
	plan_id uuid not null,
	name text not null check (
		char_length(btrim(name)) between 1 and 40 and name !~ '[[:cntrl:]]'
		and not private.has_personnummer(name)
	),
	-- What the friend wrote with the answer, which the members see.
	message text check (
		char_length(btrim(message)) between 1 and 200 and not private.has_personnummer(message)
	),
	-- The members' own words about the friend, which the friend never sees.
	note text check (
		char_length(btrim(note)) between 1 and 200 and not private.has_personnummer(note)
	),
	-- "I can't this time". Neither this nor a part: has not answered.
	declined boolean not null default false,
	-- The browser that answered on the link; null for someone a member has added.
	-- Never given to the members: whoever knows it can change the answer.
	guest_id uuid,
	from_link boolean not null generated always as (guest_id is not null) stored,
	-- When they answered on the link.
	answered_at timestamptz,
	-- A member has changed the answer since.
	corrected boolean not null default false,
	-- A member has said that this is not the person of the same name on the list.
	told_apart boolean not null default false,
	created_by uuid references auth.users (id) on delete set null,
	created_at timestamptz not null default now(),
	unique (plan_id, guest_id),
	unique (id, plan_id, household_id),
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade
);

comment on table public.move_helper is
	'Friends who are asked to help with a move, and their answers; deleted 14 days after it (spec 7.19).';

create index move_helper_household_id_idx on public.move_helper (household_id);
create index move_helper_created_by_idx on public.move_helper (created_by);

-- Which parts a friend comes to.
create table public.move_helper_part (
	helper_id uuid not null,
	part_id uuid not null,
	plan_id uuid not null,
	household_id uuid not null,
	-- When the part was as they said yes: it may be moved afterwards.
	day date not null,
	starts_at time(0),
	primary key (helper_id, part_id),
	foreign key (helper_id, plan_id, household_id)
		references public.move_helper (id, plan_id, household_id) on delete cascade,
	foreign key (part_id, plan_id, household_id)
		references public.move_part (id, plan_id, household_id) on delete cascade
);

comment on table public.move_helper_part is 'Which parts of a move a friend comes to (spec 7.19).';

create index move_helper_part_part_idx on public.move_helper_part (part_id, plan_id, household_id);
create index move_helper_part_household_idx on public.move_helper_part (household_id);

-- Which answers a member has been told about.
create table public.move_helper_notice (
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	told_until timestamptz not null,
	primary key (plan_id, user_id)
);

comment on table public.move_helper_notice is
	'Until when a member has been told about friends'' answers (spec 7.19). Server only.';

create index move_helper_notice_user_id_idx on public.move_helper_notice (user_id);

-- A plan has room for 12 parts.
create function private.limit_move_parts()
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
	if (select count(*) >= 12 from public.move_part i where i.plan_id = new.plan_id) then
		raise exception 'too_many_parts' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.limit_move_parts() from public;

create trigger move_part_limit
	before insert on public.move_part
	for each row execute function private.limit_move_parts();

-- ---------------------------------------------------------------------------
-- The links
-- ---------------------------------------------------------------------------

-- A link may last 30 days, or until 3 days after the move or its last part when that is later,
-- so that friends can be asked in good time; never more than a year.
create function private.helper_link_last_day(p_plan_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
	select least(
		greatest(
			local.today + 30,
			mp.move_in_on + 3,
			(select max(p.day) + 3 from public.move_part p where p.plan_id = mp.id)
		),
		local.today + 365
	)
	from public.move_plan mp
	cross join lateral (select (now() at time zone 'Europe/Stockholm')::date as today) local
	where mp.id = p_plan_id;
$$;

revoke all on function private.helper_link_last_day(uuid) from public;

-- As in 20270101063301_helper_link.sql, but for how long a link may last.
create or replace function public.create_helper_link(
	p_listing_id uuid, p_until date, p_language text, p_label text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_plan_id uuid;
	v_id uuid;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;
	select mp.id into v_plan_id
	from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = v_household_id;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	if p_until is null or p_until < v_today or p_until > private.helper_link_last_day(v_plan_id)
		or p_language is null or p_language not in ('sv', 'en')
		or char_length(btrim(p_label)) > 100
	then
		raise exception 'invalid_helper_link' using errcode = 'P0001';
	end if;

	insert into public.helper_link (household_id, plan_id, label, language, expires_at)
	values (
		v_household_id, v_plan_id, nullif(btrim(p_label), ''), p_language,
		(p_until + time '23:59:59') at time zone 'Europe/Stockholm'
	)
	returning id into v_id;
	return v_id;
end;
$$;

create or replace function public.extend_helper_link(p_link_id uuid, p_until date)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_expires_at timestamptz := (p_until + time '23:59:59') at time zone 'Europe/Stockholm';
	v_plan_id uuid;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	select l.plan_id into v_plan_id
	from public.helper_link l
	where l.id = p_link_id and l.household_id = private.current_household_id()
		and l.revoked_at is null and l.expires_at > now();
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	if p_until is null or p_until < v_today or p_until > private.helper_link_last_day(v_plan_id) then
		raise exception 'invalid_helper_link' using errcode = 'P0001';
	end if;
	-- A link that works longer already, as when both members extend it, keeps its day.
	update public.helper_link
	set expires_at = greatest(expires_at, v_expires_at)
	where id = p_link_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- What the members do
-- ---------------------------------------------------------------------------

-- Opens the invite, which every link of the move that works then shows, and makes a link when
-- none does. Returns the new link's id, or null.
create function public.open_move_invite(p_listing_id uuid, p_language text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
	v_plan_id uuid;
	v_last date;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	-- Locked, so two phones do not make a link each.
	select mp.id into v_plan_id
	from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = v_household_id
	for no key update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	select max(p.day) into v_last from public.move_part p where p.plan_id = v_plan_id;
	if v_last is null or v_last < (now() at time zone 'Europe/Stockholm')::date then
		raise exception 'no_parts_ahead' using errcode = 'P0001';
	end if;

	insert into public.move_invite (plan_id, household_id, open, opened_at)
	values (v_plan_id, v_household_id, true, now())
	on conflict (plan_id) do update set
		open = true,
		opened_at = case when move_invite.open then move_invite.opened_at else now() end;

	if exists (
		select 1 from public.helper_link l
		where l.plan_id = v_plan_id and l.revoked_at is null and l.expires_at > now()
	) then
		return null;
	end if;
	return public.create_helper_link(
		p_listing_id,
		-- As the app suggests: 3 days after all of it.
		(select least(greatest(v_last, mp.move_in_on) + 3, private.helper_link_last_day(mp.id))
			from public.move_plan mp where mp.id = v_plan_id),
		p_language
	);
end;
$$;

revoke all on function public.open_move_invite(uuid, text) from public, anon;
grant execute on function public.open_move_invite(uuid, text) to authenticated;

-- The links then only say where things go, except to those who have said yes, who still see
-- their own parts. No answer is taken, and those given are kept.
create function public.close_move_invite(p_listing_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
	update public.move_invite i set open = false
	from public.move_plan mp
	where mp.id = i.plan_id and mp.listing_id = p_listing_id
		and mp.household_id = private.current_household_id();
$$;

revoke all on function public.close_move_invite(uuid) from public, anon;
grant execute on function public.close_move_invite(uuid) to authenticated;

-- Adds someone who has not answered on the link, or corrects anyone on the list (p_id).
create function public.save_move_helper(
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
			set day = excluded.day, starts_at = excluded.starts_at;
	return v_id;
end;
$$;

revoke all on function public.save_move_helper(uuid, uuid, text, uuid[], boolean, text) from public, anon;
grant execute on function public.save_move_helper(uuid, uuid, text, uuid[], boolean, text) to authenticated;

-- A member says that who answered on the link (p_answer) is the one they added (p_added).
-- The answer stands, and the members' notes about both are kept.
create function public.merge_move_helpers(p_answer uuid, p_added uuid)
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

revoke all on function public.merge_move_helpers(uuid, uuid) from public, anon;
grant execute on function public.merge_move_helpers(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- What the link shows and takes
-- ---------------------------------------------------------------------------

-- A part as a friend sees it. A trip goes between the towns of moving out and moving in.
create function private.move_part_payload(p public.move_part)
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
		'starts_at', to_char(p.starts_at, 'HH24:MI'),
		'ends_at', to_char(p.ends_at, 'HH24:MI'),
		'town', btrim(p.town),
		'floor', p.floor,
		'lift', p.lift,
		'needed', p.needed
	) || case when p.kind = 'trip' then jsonb_build_object(
		'from', (select btrim(o.town) from public.move_part o
			where o.plan_id = p.plan_id and o.kind = 'out' and o.town is not null
			order by o.day, o.starts_at nulls last, o.created_at, o.id limit 1),
		'to', (select btrim(o.town) from public.move_part o
			where o.plan_id = p.plan_id and o.kind = 'in' and o.town is not null
			order by o.day, o.starts_at nulls last, o.created_at, o.id limit 1)
	) else '{}' end;
$$;

revoke all on function private.move_part_payload(public.move_part) from public;

-- The parts as friends see them: how many come, never who.
create function private.invite_payload(p_plan_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object('parts', (
		select coalesce(jsonb_agg(private.move_part_payload(p) || jsonb_build_object(
			'coming', (select count(*) from public.move_helper_part hp where hp.part_id = p.id)
		) order by p.day, p.starts_at nulls last, p.created_at, p.id), '[]')
		from public.move_part p
		where p.plan_id = i.plan_id
	))
	from public.move_invite i
	where i.plan_id = p_plan_id and i.open;
$$;

revoke all on function private.invite_payload(uuid) from public;

-- As in 20270101063301_helper_link.sql, plus the invite, null while it is closed.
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
			'invite', private.invite_payload(v_link.plan_id),
			-- It has been open, so that the page can say that it no longer is.
			'invite_closed', exists (
				select 1 from public.move_invite i
				where i.plan_id = v_link.plan_id and not i.open and i.opened_at is not null
			)
		);
end;
$$;

-- The plan that a link that works, with an open invite, is about; null for any other.
create function private.invited_plan(p_token text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
	select l.plan_id
	from public.helper_link l
	join public.move_invite i on i.plan_id = l.plan_id and i.open
	where l.token = p_token and l.revoked_at is null and l.expires_at > now();
$$;

revoke all on function private.invited_plan(text) from public;

-- What this browser has answered, with the parts it said yes to; null when it has not. Also
-- once the invite is closed: who is coming still needs to know when and where.
create function public.my_move_answer(p_token text, p_guest uuid)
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
		'parts', (
			select coalesce(jsonb_agg(private.move_part_payload(p) || jsonb_build_object(
				-- What they said yes to, when it has been moved since.
				'was', case when (hp.day, hp.starts_at) is distinct from (p.day, p.starts_at)
					then jsonb_build_object(
						'day', hp.day, 'starts_at', to_char(hp.starts_at, 'HH24:MI')
					) end
			) order by p.day, p.starts_at nulls last, p.created_at, p.id), '[]')
			from public.move_helper_part hp
			join public.move_part p on p.id = hp.part_id
			where hp.helper_id = h.id
		)
	)
	from public.helper_link l
	join public.move_helper h on h.plan_id = l.plan_id
	where l.token = p_token and l.revoked_at is null and l.expires_at > now()
		and h.guest_id = p_guest;
$$;

revoke all on function public.my_move_answer(text, uuid) from public;
grant execute on function public.my_move_answer(text, uuid) to anon, authenticated;

-- A friend's answer, or a change of it: the one way someone without an account can write
-- here. At most 40 answers for a move, one for each browser (p_guest, which the app makes
-- up), and 120 writes an hour.
create function public.answer_move_invite(
	p_token text, p_guest uuid, p_name text, p_parts uuid[], p_declined boolean, p_note text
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
		-- Not now(): who waited for the lock answers last, and is not skipped by a notice.
		answered_at = clock_timestamp()
	where id = v_id;
	-- What has been is left as it was.
	delete from public.move_helper_part hp
		using public.move_part p
		where hp.helper_id = v_id and p.id = hp.part_id and p.day >= v_today
			and not (hp.part_id = any (v_parts));
	insert into public.move_helper_part (helper_id, part_id, plan_id, household_id, day, starts_at)
		select v_id, p.id, v_plan_id, v_invite.household_id, p.day, p.starts_at
		from public.move_part p where p.id = any (v_parts)
		on conflict (helper_id, part_id) do update
			set day = excluded.day, starts_at = excluded.starts_at;
end;
$$;

revoke all on function public.answer_move_invite(text, uuid, text, uuid[], boolean, text) from public;
grant execute on function public.answer_move_invite(text, uuid, text, uuid[], boolean, text)
	to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The hourly run
-- ---------------------------------------------------------------------------

-- One entry per member and move with answers from the link they have not been told about.
-- `until` is the newest of them, which the server saves in move_helper_notice.
create function public.pending_helper_answers()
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
				select coalesce(jsonb_agg(jsonb_build_object('kind', pt.kind, 'name', btrim(pt.name))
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

revoke all on function public.pending_helper_answers() from public, anon, authenticated;
grant execute on function public.pending_helper_answers() to service_role;

-- 14 days after the last part of a move (the move itself when it has none), the names and the
-- answers go, and the invite closes. Returns how many people were deleted.
create function public.prune_move_helpers()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plans uuid[];
	v_count integer;
begin
	select array_agg(mp.id) into v_plans
	from public.move_plan mp
	where coalesce(
		(select max(p.day) from public.move_part p where p.plan_id = mp.id),
		mp.move_in_on
	) < (now() at time zone 'Europe/Stockholm')::date - 14;
	update public.move_invite set open = false where plan_id = any (v_plans) and open;
	delete from public.move_helper_notice where plan_id = any (v_plans);
	delete from public.move_helper where plan_id = any (v_plans);
	get diagnostics v_count = row_count;
	return v_count;
end;
$$;

revoke all on function public.prune_move_helpers() from public, anon, authenticated;
grant execute on function public.prune_move_helpers() to service_role;

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change', 'listing_change', 'note',
			'answer', 'follow_up', 'question', 'opinion', 'rating', 'helper_answer'
		)
	);

alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'warning_signs', 'alerts', 'digests', 'reminders',
		'listing_changes', 'queue_reminders', 'move_reminders', 'vacancy_pages',
		'status_notices', 'prune_notifications', 'viewing_photos', 'plan_readings', 'summaries',
		'surroundings',
		'helper_answers'
	));

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.move_part enable row level security;
alter table public.move_invite enable row level security;
alter table public.move_helper enable row level security;
alter table public.move_helper_part enable row level security;
alter table public.move_helper_notice enable row level security;

revoke all on public.move_part, public.move_invite, public.move_helper, public.move_helper_part,
	public.move_helper_notice from anon, authenticated;

grant select, delete on public.move_part to authenticated;
grant insert (plan_id, kind, name, day, starts_at, ends_at, town, floor, lift, needed)
	on public.move_part to authenticated;
grant update (kind, name, day, starts_at, ends_at, town, floor, lift, needed)
	on public.move_part to authenticated;
-- Opened and closed by functions, as people and their parts are saved together by one.
grant select (plan_id, household_id, open, opened_at) on public.move_invite to authenticated;
grant select (
		id, household_id, plan_id, name, message, note, declined, from_link, answered_at, corrected,
		told_apart, created_by, created_at
	) on public.move_helper to authenticated;
grant update (told_apart) on public.move_helper to authenticated;
grant delete on public.move_helper to authenticated;
grant select on public.move_helper_part to authenticated;
grant select, insert, update, delete on public.move_helper_notice to service_role;

create policy "Members can see the parts of their household's move"
	on public.move_part for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can add parts to their household's move"
	on public.move_part for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can change the parts of their household's move"
	on public.move_part for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove parts of their household's move"
	on public.move_part for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can see their household's invite"
	on public.move_invite for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can see who helps their household"
	on public.move_helper for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can tell two of the same name apart"
	on public.move_helper for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove who helps their household"
	on public.move_helper for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can see who comes to what"
	on public.move_helper_part for select to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- The member's data download (spec 10)
-- ---------------------------------------------------------------------------
-- As in 20270101110042_move_lists.sql, plus the parts, the invite and the people.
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
						select jsonb_build_object('open', i.open, 'opened_at', i.opened_at)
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
