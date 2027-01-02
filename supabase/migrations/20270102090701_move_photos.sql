-- Photos that friends send through the helpers' link, and the members' own, for the memories
-- of the move (issue #436, spec 7.19). Someone without an account sends files here, so the
-- limits are in the database, and only the app's server may reserve a place for a file.
--
-- Safe to apply while the current app runs: new tables and functions, one more parameter with
-- a default in set_move_invite(), and one more key in shared_helper_page(), admin_usage() and
-- export_my_data(), which the app that runs leaves alone.

-- ---------------------------------------------------------------------------
-- Whether and when a link takes photos
-- ---------------------------------------------------------------------------

alter table public.move_invite add column photos boolean not null default true;
grant select (photos) on public.move_invite to authenticated;

-- How many photos have come through the link since when. A removed photo still counts, or
-- sending and removing could go on for ever.
alter table public.helper_link
	add column photos_since timestamptz not null default now(),
	add column photos_sent smallint not null default 0;

create function private.move_first_day(p_plan_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
	select least(mp.move_in_on, (select min(p.day) from public.move_part p where p.plan_id = mp.id))
	from public.move_plan mp where mp.id = p_plan_id;
$$;

create function private.move_last_day(p_plan_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
	select greatest(mp.move_in_on, (select max(p.day) from public.move_part p where p.plan_id = mp.id))
	from public.move_plan mp where mp.id = p_plan_id;
$$;

-- From the first day of the move, while the household wants them. Until the link ends, and
-- never later than two weeks after the move.
create function private.takes_photos(p_plan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce((select i.photos from public.move_invite i where i.plan_id = p_plan_id), true)
		and private.move_clock()::date between private.move_first_day(p_plan_id)
			and private.move_last_day(p_plan_id) + 14;
$$;

revoke all on function private.move_first_day(uuid) from public;
revoke all on function private.move_last_day(uuid) from public;
revoke all on function private.takes_photos(uuid) from public;

-- ---------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------

create table public.move_photo (
	-- Made in the browser, so sending the same photo again adds no second one.
	id uuid primary key,
	plan_id uuid not null,
	household_id uuid not null,
	-- In the viewing-photos bucket; set by the trigger.
	path text not null unique,
	small_path text not null unique,
	-- A friend's: the link it came through, and the browser that sent it, which is never the
	-- one that answered the invite and which the members do not get.
	link_id uuid references public.helper_link (id) on delete set null,
	guest_id uuid,
	from_friend boolean not null default false,
	-- A member's own. Null for a friend's, and once the account is deleted.
	uploaded_by uuid default auth.uid() references public.profile (id) on delete set null,
	-- As the camera noted it; null when it did not, or when that cannot be right.
	taken_at timestamptz,
	-- A friend's photo is kept only when a member saves it.
	saved_at timestamptz,
	created_at timestamptz not null default now(),
	uploaded_at timestamptz,
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade
);

comment on table public.move_photo is
	'Photos of a move, from friends with the helpers'' link and from the members (spec 7.19); the files are in the viewing-photos bucket.';

create index move_photo_plan_id_idx on public.move_photo (plan_id, household_id);
create index move_photo_household_id_idx on public.move_photo (household_id);
create index move_photo_link_id_idx on public.move_photo (link_id);
create index move_photo_guest_id_idx on public.move_photo (guest_id);
create index move_photo_uploaded_by_idx on public.move_photo (uploaded_by);

-- A time that cannot be right is none: before the move began, or in the future.
create function private.move_photo_time(p_plan_id uuid, p_taken timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
	select p_taken
	where p_taken <= now() + interval '5 minutes'
		and (p_taken at time zone 'Europe/Stockholm')::date >= private.move_first_day(p_plan_id) - 1;
$$;

revoke all on function private.move_photo_time(uuid, timestamptz) from public;

-- The database names the files. A move has room for 150 photos from friends and 50 from the
-- members, so that what others send never takes the members' own places.
create function private.check_move_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_listing uuid;
begin
	if tg_op = 'UPDATE' then
		new.taken_at := private.move_photo_time(new.plan_id, new.taken_at);
		return new;
	end if;
	select p.listing_id, p.household_id into v_listing, new.household_id
		from public.move_plan p
		where p.id = new.plan_id
			and (new.guest_id is not null or p.household_id = private.current_household_id())
		-- Locked, so two phones cannot both take the last place.
		for no key update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	new.from_friend := new.guest_id is not null;
	-- A photo sent again meets its own row, which is not one more.
	if (
		select count(*) >= case when new.from_friend then 150 else 50 end
		from public.move_photo p
		where p.plan_id = new.plan_id and p.from_friend = new.from_friend and p.id <> new.id
	) then
		raise exception 'too_many_photos' using errcode = 'P0001';
	end if;
	new.path := new.household_id || '/' || v_listing || '/move/' || new.id || '.jpg';
	new.small_path := new.household_id || '/' || v_listing || '/move/' || new.id || '-small.jpg';
	new.taken_at := private.move_photo_time(new.plan_id, new.taken_at);
	new.saved_at := case when new.from_friend then null else now() end;
	-- Sent again after its row was cleared away: the files are wanted after all.
	delete from public.viewing_photo_removal r where r.path in (new.path, new.small_path);
	return new;
end;
$$;

revoke all on function private.check_move_photo() from public;

create trigger move_photo_check
	before insert or update of taken_at on public.move_photo
	for each row execute function private.check_move_photo();

-- Fires for cascades too: a removed plan, listing or household queues its photos.
create trigger move_photo_removal
	after delete on public.move_photo
	for each row execute function private.queue_viewing_photo_removal();

alter table public.move_photo enable row level security;
revoke all on public.move_photo from anon, authenticated;
-- Without guest_id: whose browser it was is nothing the members are told.
grant select (
	id, plan_id, household_id, path, small_path, link_id, from_friend, uploaded_by, taken_at,
	saved_at, created_at, uploaded_at
) on public.move_photo to authenticated;
grant insert (id, plan_id, taken_at) on public.move_photo to authenticated;
grant update (saved_at, uploaded_at) on public.move_photo to authenticated;
grant delete on public.move_photo to authenticated;
grant select, update, delete on public.move_photo to service_role;

create policy "Members can see their household's photos of a move"
	on public.move_photo for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can add photos of their household's move"
	on public.move_photo for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can save their household's photos of a move"
	on public.move_photo for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove their household's photos of a move"
	on public.move_photo for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- The files, going by the photo's row, as for the viewing's photos.
create policy "Members can see their household's move photo files"
	on storage.objects for select to authenticated
	using (
		bucket_id = 'viewing-photos'
		and exists (
			select 1 from public.move_photo p where objects.name in (p.path, p.small_path)
		)
	);
create policy "Members can upload files for their household's move photos"
	on storage.objects for insert to authenticated
	with check (
		bucket_id = 'viewing-photos'
		and exists (
			select 1 from public.move_photo p where objects.name in (p.path, p.small_path)
		)
	);

-- ---------------------------------------------------------------------------
-- A friend's photo
-- ---------------------------------------------------------------------------

-- Reserves a place for a photo from someone with the link, before its file is read. Only the
-- app's server may ask. A browser's id can be thrown away, so the limits that hold are the
-- ones per link and hour, and per move (private.check_move_photo()).
create function public.reserve_move_photo(p_token text, p_guest uuid, p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_link public.helper_link;
	v_photo public.move_photo;
begin
	if p_guest is null or p_id is null then
		raise exception 'photos_closed' using errcode = 'P0001';
	end if;
	-- One at a time, so that the limits hold.
	select * into v_link from public.helper_link l
	where l.token = p_token and l.revoked_at is null and l.expires_at > now()
	for no key update;
	if not found or not private.takes_photos(v_link.plan_id) then
		raise exception 'photos_closed' using errcode = 'P0001';
	end if;

	select * into v_photo from public.move_photo p where p.id = p_id;
	if found then
		-- Sent again, as when the answer did not arrive.
		if v_photo.guest_id is distinct from p_guest or v_photo.plan_id <> v_link.plan_id then
			raise exception 'photos_closed' using errcode = 'P0001';
		end if;
	else
		if (
			select count(*) >= 30 from public.move_photo p
			where p.plan_id = v_link.plan_id and p.guest_id = p_guest
		) then
			raise exception 'too_many_photos' using errcode = 'P0001';
		end if;
		if v_link.photos_since < now() - interval '1 hour' then
			update public.helper_link set photos_since = now(), photos_sent = 1 where id = v_link.id;
		elsif v_link.photos_sent >= 100 then
			raise exception 'photos_busy' using errcode = 'P0001';
		else
			update public.helper_link set photos_sent = photos_sent + 1 where id = v_link.id;
		end if;
		insert into public.move_photo (id, plan_id, household_id, link_id, guest_id, uploaded_by)
		values (p_id, v_link.plan_id, v_link.household_id, v_link.id, p_guest, null)
		returning * into v_photo;
	end if;
	return jsonb_build_object(
		'path', v_photo.path, 'small_path', v_photo.small_path, 'done', v_photo.uploaded_at is not null
	);
end;
$$;

revoke all on function public.reserve_move_photo(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_move_photo(text, uuid, uuid) to service_role;

-- What a browser has sent, newest last, also once the link has ended. By the link's move, or
-- when the link has been deleted by the browser alone.
create function public.sent_move_photos(p_token text, p_guest uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(p.id order by p.created_at, p.id), '[]')
	from public.move_photo p
	left join public.helper_link l on l.token = p_token
	where p.guest_id = p_guest and p.uploaded_at is not null
		and case when l.id is null then p.link_id is null else p.plan_id = l.plan_id end;
$$;

revoke all on function public.sent_move_photos(text, uuid) from public, anon, authenticated;
grant execute on function public.sent_move_photos(text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- One notice, and the end
-- ---------------------------------------------------------------------------

create table public.move_photo_notice (
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	-- The last day of the move it was about.
	day date not null,
	primary key (plan_id, user_id)
);

comment on table public.move_photo_notice is
	'The move whose photos a member has been told to look at (spec 7.19). Server only.';

create index move_photo_notice_user_id_idx on public.move_photo_notice (user_id);
alter table public.move_photo_notice enable row level security;
revoke all on public.move_photo_notice from anon, authenticated;
grant select, insert, update, delete on public.move_photo_notice to service_role;

-- Who to tell that friends have sent photos: once per move, from 17:00 the day after its last
-- day, when everyone has slept.
create function public.pending_photo_notices(p_now timestamptz default now())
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
		'day', photos.last,
		'count', photos.count
	) order by p.id), '[]')
	from (
		select f.plan_id, count(*) as count, private.move_last_day(f.plan_id) as last
		from public.move_photo f
		where f.from_friend and f.saved_at is null and f.uploaded_at is not null
		group by f.plan_id
	) photos
	join public.move_plan mp on mp.id = photos.plan_id
	join public.profile p on p.household_id = mp.household_id
	join public.user_preferences up on up.user_id = p.id
	left join public.move_photo_notice n on n.plan_id = mp.id and n.user_id = p.id
	where n.day is distinct from photos.last
		and (p_now at time zone 'Europe/Stockholm')
			between photos.last + 1 + time '17:00' and photos.last + 30 + time '23:59';
$$;

revoke all on function public.pending_photo_notices(timestamptz) from public, anon, authenticated;
grant execute on function public.pending_photo_notices(timestamptz) to service_role;

-- Photos from friends that nobody saved go 30 days after the move.
create function public.prune_move_photos()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_count integer;
begin
	delete from public.move_photo f
	where f.from_friend and f.saved_at is null
		and private.move_last_day(f.plan_id) < private.move_clock()::date - 30;
	get diagnostics v_count = row_count;
	return v_count;
end;
$$;

revoke all on function public.prune_move_photos() from public, anon, authenticated;
grant execute on function public.prune_move_photos() to service_role;

-- ---------------------------------------------------------------------------
-- The link, the settings, the admin's numbers and the download
-- ---------------------------------------------------------------------------

-- Same as before (20270101141501_invite_settings.sql), plus "photos" and "moved".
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
			),
			'photos', private.takes_photos(v_link.plan_id),
			'moved', coalesce(
				private.move_last_day(v_link.plan_id) < private.move_clock()::date, false
			)
		);
end;
$$;

-- Same as before (20270101141501_invite_settings.sql), plus whether friends can send photos.
drop function public.set_move_invite(uuid, text, text, text, boolean, integer);
create function public.set_move_invite(
	p_listing_id uuid, p_times text, p_addresses text, p_addresses_to text, p_names boolean,
	p_keep_days integer, p_photos boolean default null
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
		plan_id, household_id, show_times, show_addresses, addresses_to, show_names, keep_days,
		photos
	)
	values (
		v_plan.id, v_plan.household_id, p_times, p_addresses, p_addresses_to, p_names, p_keep_days,
		coalesce(p_photos, true)
	)
	on conflict (plan_id) do update set
		show_times = excluded.show_times,
		show_addresses = excluded.show_addresses,
		addresses_to = excluded.addresses_to,
		show_names = excluded.show_names,
		keep_days = excluded.keep_days,
		-- The app before this parameter says nothing of photos.
		photos = coalesce(p_photos, i.photos),
		settings_at = case when i.show_addresses = excluded.show_addresses then i.settings_at else now() end;
end;
$$;

revoke all on function public.set_move_invite(uuid, text, text, text, boolean, integer, boolean)
	from public, anon;
grant execute on function public.set_move_invite(uuid, text, text, text, boolean, integer, boolean)
	to authenticated;

-- Same as before (20261221225722_transit_times.sql), plus how much the files take.
create or replace function public.admin_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	result jsonb;
begin
	perform private.require_admin();

	with weeks as (
		select generate_series(
			date_trunc('week', (now() at time zone 'Europe/Stockholm')) - interval '7 weeks',
			date_trunc('week', (now() at time zone 'Europe/Stockholm')),
			interval '1 week'
		)::date as week
	),
	signups as (
		select w.week, count(u.id)::integer as count
		from weeks w
		left join auth.users u
			on date_trunc('week', u.created_at at time zone 'Europe/Stockholm')::date = w.week
		group by w.week
	),
	activity as (
		select p.household_id, u.last_sign_in_at as at
		from public.profile p
		join auth.users u on u.id = p.id
		where p.household_id is not null
		union all
		select household_id, changed_at from public.listing_status
		union all
		select household_id, created_at from public.listing_note
		union all
		select household_id, updated_at from public.listing_rating
		union all
		select household_id, hidden_at from public.listing_hidden
	),
	active as (
		select household_id, max(at) as last_at
		from activity
		where at is not null
		group by household_id
	)
	select jsonb_build_object(
		'signups', coalesce(
			(select jsonb_agg(jsonb_build_object('week', s.week, 'count', s.count) order by s.week)
				from signups s),
			'[]'::jsonb
		),
		'households', (select count(*) from public.household)::integer,
		'active_7d', (
			select count(*) from active a
			join public.household h on h.id = a.household_id
			where a.last_at >= now() - interval '7 days'
		)::integer,
		'active_30d', (
			select count(*) from active a
			join public.household h on h.id = a.household_id
			where a.last_at >= now() - interval '30 days'
		)::integer,
		'members', (select count(*) from public.profile where household_id is not null)::integer,
		'push_members', (select count(distinct user_id) from public.push_subscription)::integer,
		'push_subscriptions', (select count(*) from public.push_subscription)::integer,
		-- Everything in Storage, which the free plan gives 1 GB.
		'storage_bytes', (
			select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o
		),
		'api', coalesce(
			(select jsonb_agg(
				jsonb_build_object('service', a.service, 'day', a.day, 'calls', a.calls)
				order by a.day desc, a.service
			)
				from public.api_usage a
				where a.day > (now() at time zone 'utc')::date - 7),
			'[]'::jsonb
		),
		'api_month', coalesce(
			(select jsonb_agg(jsonb_build_object('service', t.service, 'calls', t.calls) order by t.service)
				from (
					select service, sum(calls)::integer as calls
					from public.api_usage
					where day >= date_trunc('month', now() at time zone 'utc')::date
					group by service
				) t),
			'[]'::jsonb
		)
	) into result;

	return result;
end;
$$;

-- Same as before (20270101234341_day_of_the_move.sql), plus "move_photo" under each moving plan and "photos" in its invite.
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
					'plan_photo_no', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pq), v_user_id, array['household_id', 'listing_id']
								) order by pq.plan_url, pq.kind, pq.x, pq.y
							), '[]')
						from public.plan_photo_no pq
						where pq.listing_id = l.id and pq.household_id = v_household_id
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
								'food_question', i.food_question, 'van_url', i.van_url,
								'photos', i.photos
							)
						from public.move_invite i
						where i.plan_id = mp.id and i.household_id = v_household_id
					),
					-- When and by whom; the picture itself is on the memories' page.
					'move_photo', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(ph), v_user_id,
									array[
										'household_id', 'plan_id', 'path', 'small_path', 'link_id', 'guest_id'
									],
									array['uploaded_by']
								) order by ph.created_at, ph.id
							), '[]')
						from public.move_photo ph
						where ph.plan_id = mp.id and ph.household_id = v_household_id
							and ph.uploaded_at is not null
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
									-- When they came, and when they said they would if they were late.
									'day', (
										select coalesce(jsonb_object_agg(hp.part_id, jsonb_build_object(
												'here_at', hp.here_at, 'late_to', hp.late_to
											)), '{}')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
											and (hp.here_at is not null or hp.late_to is not null)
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
