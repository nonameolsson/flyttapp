-- A log of what admins do (issue #122): who did what, to what, and when.
-- Every admin_* function that changes something writes one row through
-- private.log_admin_action(), in the same transaction, so an action that
-- fails leaves no row. Admin > Översikt shows the latest.
--
-- The log holds ids only, never names, emails or free text; admin_actions()
-- looks names up when it is read. Rows are deleted after a year.
--
-- The functions below are otherwise unchanged. Adds a table and functions and
-- keeps every signature; the running app is fine with it.

create table public.admin_action (
	id uuid primary key default gen_random_uuid(),
	created_at timestamptz not null default now(),
	-- Null once the admin's account is deleted.
	admin_id uuid references auth.users (id) on delete set null,
	action text not null check (action in (
		'create_household', 'remove_household', 'cancel_invitation',
		'add_search_area', 'update_search_area', 'remove_search_area',
		'add_landlord', 'update_landlord', 'remove_landlord',
		'add_suggested_landlord', 'decline_landlord_suggestion',
		'remove_listing', 'restore_listing', 'split_listing',
		'add_admin', 'remove_admin', 'set_ai_enabled',
		'pause_source', 'resume_source'
	)),
	-- The id of what the action was done to: a uuid, a landlord's id or a
	-- source's name, depending on the action. No foreign key, so the row
	-- outlives what was removed.
	target_id text,
	-- A few more ids or flags, e.g. {"household_id": "..."}. No personal data.
	details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object')
);

comment on table public.admin_action is
	'What admins did (issue #122): ids only, no names or emails. Kept for a year.';

create index admin_action_created_idx on public.admin_action (created_at desc);
create index admin_action_admin_idx on public.admin_action (admin_id);

alter table public.admin_action enable row level security;
-- Written and read only by the functions below, so no one can change the log
-- through the API.
revoke all on public.admin_action from anon, authenticated;

-- Logs an action by the signed-in admin, and drops rows older than a year.
create function private.log_admin_action(
	p_action text,
	p_target text,
	p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
	delete from public.admin_action where created_at < now() - interval '1 year';
	insert into public.admin_action (admin_id, action, target_id, details)
	values ((select auth.uid()), p_action, p_target, p_details);
$$;

revoke all on function private.log_admin_action(text, text, jsonb)
	from public, anon, authenticated;

-- The latest actions, newest first, for Admin > Översikt and the whole log
-- (p_offset skips the newer ones). Names come from
-- the rows as they are now; target_name is null when the target is gone or
-- has no name. Never says which household a listing belongs to.
create function public.admin_actions(p_limit integer default 20, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	return coalesce((
		select jsonb_agg(jsonb_build_object(
			'id', l.id,
			'created_at', l.created_at,
			'action', l.action,
			'admin_name', (
				select coalesce(p.display_name, p.email) from public.profile p where p.id = l.admin_id
			),
			'target_id', l.target_id,
			'target_name', case
				when l.action in ('create_household', 'remove_household', 'cancel_invitation') then
					(select h.name from public.household h where h.id::text = l.target_id)
				when l.action in ('add_search_area', 'update_search_area', 'remove_search_area') then
					(select a.name from public.search_area a where a.id::text = l.target_id)
				when l.action in (
					'add_landlord', 'update_landlord', 'remove_landlord', 'add_suggested_landlord'
				) then
					(select o.name from public.landlord o where o.id = l.target_id)
				when l.action = 'decline_landlord_suggestion' then
					(select s.name from public.landlord_suggestion s where s.id::text = l.target_id)
				when l.action in ('remove_listing', 'restore_listing', 'split_listing') then
					(select coalesce(b.title, b.address) from public.listing b where b.id::text = l.target_id)
				when l.action in ('add_admin', 'remove_admin') then
					(select coalesce(p.display_name, p.email) from public.profile p
						where p.id::text = l.target_id)
			end,
			'household_name', (
				select h.name from public.household h where h.id::text = l.details ->> 'household_id'
			),
			'details', l.details
		) order by l.created_at desc, l.id)
		from (
			select * from public.admin_action
			order by created_at desc, id
			limit least(greatest(coalesce(p_limit, 20), 1), 101)
			offset greatest(coalesce(p_offset, 0), 0)
		) l
	), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_actions(integer, integer) from public, anon;
grant execute on function public.admin_actions(integer, integer) to authenticated;

-- Households.

create or replace function public.admin_create_household(p_name text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_name text := btrim(coalesce(p_name, ''));
	v_email text := lower(btrim(coalesce(p_email, '')));
	v_existing public.profile;
	v_household_id uuid;
begin
	perform private.require_admin();

	if v_name = '' or char_length(v_name) > 100 then
		raise exception 'name_required' using errcode = '22023';
	end if;
	if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
		raise exception 'invalid_email' using errcode = '22023';
	end if;

	select * into v_existing from public.profile where email = v_email;
	if v_existing.household_id is not null then
		raise exception 'in_other_household' using errcode = 'P0001';
	end if;
	if exists (
		select 1 from public.household_invitation where email = v_email and accepted_at is null
	) then
		raise exception 'already_invited' using errcode = 'P0001';
	end if;

	insert into public.household (name, created_by)
	values (v_name, (select auth.uid()))
	returning id into v_household_id;

	if v_existing.id is not null then
		update public.profile set
			household_id = v_household_id,
			left_household_name = null,
			left_household_reason = null,
			left_household_at = null
			where id = v_existing.id;
		insert into public.household_invitation (household_id, email, invited_by, accepted_at)
		values (v_household_id, v_email, (select auth.uid()), now());
		perform private.log_admin_action('create_household', v_household_id::text, '{"result": "joined"}');
		return jsonb_build_object('household_id', v_household_id, 'result', 'joined');
	end if;

	insert into public.household_invitation (household_id, email, invited_by)
	values (v_household_id, v_email, (select auth.uid()));
	perform private.log_admin_action('create_household', v_household_id::text, '{"result": "invited"}');
	return jsonb_build_object('household_id', v_household_id, 'result', 'invited');
end;
$$;

create or replace function public.admin_remove_household(p_household uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	if exists (select 1 from public.profile where household_id = p_household) then
		raise exception 'household_has_members' using errcode = 'P0001';
	end if;
	delete from public.household where id = p_household;
	if found then
		perform private.log_admin_action('remove_household', p_household::text);
	end if;
end;
$$;

create or replace function public.admin_cancel_invitation(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_email text := lower(btrim(coalesce(p_email, '')));
	v_user uuid;
	v_household uuid;
begin
	perform private.require_admin();

	with deleted as (
		delete from public.household_invitation
		where email = v_email and accepted_at is null
		returning household_id
	)
	select d.household_id into v_household from deleted d limit 1;
	if found then
		perform private.log_admin_action('cancel_invitation', v_household::text, '{"result": "deleted"}');
		return jsonb_build_object('result', 'deleted');
	end if;

	select p.id, p.household_id into v_user, v_household
	from public.profile p
	join auth.users u on u.id = p.id
	where p.email = v_email
		and p.household_id is not null
		and u.last_sign_in_at is null
		and u.email_confirmed_at is null;
	if v_user is null then
		raise exception 'not_found' using errcode = 'P0001';
	end if;
	-- The app deletes the never-used account right after this.
	perform private.log_admin_action('cancel_invitation', v_household::text, '{"result": "account"}');
	return jsonb_build_object('result', 'account', 'user_id', v_user);
end;
$$;

-- Search areas.

create or replace function public.admin_add_search_area(
	p_household uuid,
	p_name text,
	p_center_lat double precision,
	p_center_lng double precision,
	p_qasa_area text,
	p_landlords text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_id uuid;
begin
	perform private.require_admin();

	if not exists (select 1 from public.household where id = p_household) then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	insert into public.search_area (household_id, name, center_lat, center_lng, qasa_area, landlords)
	values (
		p_household, btrim(coalesce(p_name, '')), p_center_lat, p_center_lng, p_qasa_area,
		coalesce(p_landlords, '{}')
	)
	returning id into v_id;
	perform private.log_admin_action('add_search_area', v_id::text, jsonb_build_object('household_id', p_household));
	return v_id;
end;
$$;

create or replace function public.admin_update_search_area(
	p_area uuid,
	p_name text,
	p_center_lat double precision,
	p_center_lng double precision,
	p_qasa_area text,
	p_landlords text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_name text := btrim(coalesce(p_name, ''));
	v_household uuid;
begin
	perform private.require_admin();

	update public.search_area a
	set name = v_name,
		center_lat = p_center_lat,
		center_lng = p_center_lng,
		qasa_area = p_qasa_area,
		landlords = coalesce(p_landlords, '{}'),
		-- The admin form has no town picker: keep the town while the name stays,
		-- and link a renamed area to the largest town of its new name, as the
		-- towns migration did for areas added before the picker.
		town_id = case
			when a.name = v_name then a.town_id
			else (
				select t.id from public.town t
				where lower(t.name) = lower(v_name)
				order by t.population desc
				limit 1
			)
		end
	where a.id = p_area
	returning a.household_id into v_household;

	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	perform private.log_admin_action('update_search_area', p_area::text, jsonb_build_object('household_id', v_household));
end;
$$;

create or replace function public.admin_remove_search_area(p_area uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_household uuid;
begin
	perform private.require_admin();
	delete from public.search_area where id = p_area
	returning household_id into v_household;
	if found then
		perform private.log_admin_action('remove_search_area', p_area::text, jsonb_build_object('household_id', v_household));
	end if;
end;
$$;

-- Landlords.

-- The save itself, shared by the two functions below so that adding a
-- suggested landlord is logged once.
create function private.save_landlord(
	p_id text,
	p_name text,
	p_municipality text,
	p_website text,
	p_new boolean,
	p_vacancy_url text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	if p_new then
		if exists (select 1 from public.landlord where id = p_id) then
			raise exception 'landlord_exists' using errcode = 'P0001';
		end if;
		insert into public.landlord (id, name, municipality, website, vacancy_url)
		values (
			p_id, btrim(coalesce(p_name, '')), btrim(coalesce(p_municipality, '')),
			nullif(btrim(coalesce(p_website, '')), ''),
			nullif(btrim(coalesce(p_vacancy_url, '')), '')
		);
	else
		update public.landlord
		set name = btrim(coalesce(p_name, '')),
			municipality = btrim(coalesce(p_municipality, '')),
			website = nullif(btrim(coalesce(p_website, '')), ''),
			vacancy_url = nullif(btrim(coalesce(p_vacancy_url, '')), '')
		where id = p_id;
		if not found then
			raise exception 'not_found' using errcode = 'P0002';
		end if;
	end if;
end;
$$;

revoke all on function private.save_landlord(text, text, text, text, boolean, text)
	from public, anon, authenticated;

create or replace function public.admin_save_landlord(
	p_id text,
	p_name text,
	p_municipality text,
	p_website text,
	p_new boolean,
	p_vacancy_url text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	perform private.save_landlord(p_id, p_name, p_municipality, p_website, p_new, p_vacancy_url);
	perform private.log_admin_action(
		case when p_new then 'add_landlord' else 'update_landlord' end, p_id
	);
end;
$$;

create or replace function public.admin_remove_landlord(p_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	update public.search_area
	set landlords = array_remove(landlords, p_id)
	where p_id = any (landlords);
	delete from public.landlord where id = p_id;
	if found then
		perform private.log_admin_action('remove_landlord', p_id);
	end if;
end;
$$;

create or replace function public.admin_add_suggested_landlord(
	p_suggestion uuid,
	p_id text,
	p_name text,
	p_municipality text,
	p_website text,
	p_existing boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	if not exists (
		select 1 from public.landlord_suggestion where id = p_suggestion and status = 'pending'
	) then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	if p_existing then
		if not exists (select 1 from public.landlord where id = p_id) then
			raise exception 'not_found' using errcode = 'P0002';
		end if;
	else
		perform private.save_landlord(p_id, p_name, p_municipality, p_website, true, null);
	end if;

	update public.landlord_suggestion
	set status = 'added', landlord_id = p_id, decided_at = now()
	where id = p_suggestion;
	perform private.log_admin_action(
		'add_suggested_landlord', p_id, jsonb_build_object('existing', coalesce(p_existing, false))
	);
end;
$$;

create or replace function public.admin_decline_landlord_suggestion(p_suggestion uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	update public.landlord_suggestion
	set status = 'declined', decided_at = now()
	where id = p_suggestion and status = 'pending';
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	perform private.log_admin_action('decline_landlord_suggestion', p_suggestion::text);
end;
$$;

-- Listings.

create or replace function public.admin_remove_listing(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	update public.listing set
		removed_by_admin_at = now(),
		removed_at = coalesce(removed_at, now())
	where id = p_listing;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	perform private.log_admin_action('remove_listing', p_listing::text);
end;
$$;

create or replace function public.admin_restore_listing(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	update public.listing l set
		removed_by_admin_at = null,
		removed_at = case
			when exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
			) then null
			else l.removed_at
		end
	where l.id = p_listing;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	perform private.log_admin_action('restore_listing', p_listing::text);
end;
$$;

create or replace function public.admin_split_listing_source(p_source uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_source public.listing_source;
	v_old public.listing;
	v_by_hand boolean;
	v_new uuid;
begin
	perform private.require_admin();

	select * into v_source from public.listing_source where id = p_source for update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	select * into v_old from public.listing where id = v_source.listing_id for update;
	if (select count(*) from public.listing_source where listing_id = v_old.id) < 2 then
		raise exception 'only_source' using errcode = '22023';
	end if;

	v_by_hand := v_source.source in ('manual', 'facebook');

	insert into public.listing (
		household_id, title, description, address, area, lat, lng, type, rooms, size_m2,
		rent_sek, utilities_sek, balcony, garden, build_year, renovation_year,
		available_from, available_to, closes_at, contract_type, furnished,
		first_seen_at, last_seen_at, removed_at, created_by, alerts_skipped
	)
	values (
		v_old.household_id, v_old.title, v_old.description, v_old.address, v_old.area,
		v_old.lat, v_old.lng, v_old.type, v_old.rooms, v_old.size_m2, v_old.rent_sek,
		v_old.utilities_sek, v_old.balcony, v_old.garden, v_old.build_year,
		v_old.renovation_year, v_old.available_from, v_old.available_to, v_old.closes_at,
		v_old.contract_type, v_old.furnished,
		v_source.created_at,
		coalesce(v_source.last_seen_at, v_source.created_at),
		v_source.removed_at,
		case when v_by_hand then v_old.created_by end,
		true
	)
	returning id into v_new;

	insert into public.listing_image (listing_id, household_id, url, position)
	select v_new, i.household_id, i.url, i.position
	from public.listing_image i
	where i.listing_id = v_old.id;

	update public.listing_source set listing_id = v_new where id = v_source.id;

	-- The old listing: no longer entered by hand once its hand-entered
	-- sources are gone (so its fetched source keeps it up to date), and
	-- removed once none of its sources lists it.
	update public.listing l set
		created_by = case
			when exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.source in ('manual', 'facebook')
			) then l.created_by
		end,
		removed_at = case
			when exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
			) then l.removed_at
			else coalesce(l.removed_at, now())
		end
	where l.id = v_old.id;

	perform private.log_admin_action(
		'split_listing', v_old.id::text, jsonb_build_object('new_listing_id', v_new)
	);
	return v_new;
end;
$$;

-- Admins, the AI switch and paused sources.

create or replace function public.admin_add_admin(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_user uuid;
begin
	perform private.require_admin();

	select id into v_user from public.profile
	where lower(email) = lower(trim(coalesce(p_email, '')));
	if v_user is null then
		raise exception 'account_not_found' using errcode = 'P0001';
	end if;

	insert into public.app_admin (user_id) values (v_user)
	on conflict (user_id) do nothing;
	if not found then
		raise exception 'already_admin' using errcode = 'P0001';
	end if;
	perform private.log_admin_action('add_admin', v_user::text);
	return v_user;
end;
$$;

create or replace function public.admin_remove_admin(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	-- Lock every admin row, so two admins removing each other at the same
	-- time cannot leave none.
	perform 1 from public.app_admin for update;

	if not exists (select 1 from public.app_admin where user_id = p_user) then
		raise exception 'not_found' using errcode = 'P0001';
	end if;
	if (select count(*) from public.app_admin) <= 1 then
		raise exception 'last_admin' using errcode = 'P0001';
	end if;
	delete from public.app_admin where user_id = p_user;
	perform private.log_admin_action('remove_admin', p_user::text);
end;
$$;

create or replace function public.admin_set_ai_enabled(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	update public.app_setting
	set ai_enabled = p_enabled, updated_at = now(), updated_by = (select auth.uid())
	where id;
	perform private.log_admin_action('set_ai_enabled', null, jsonb_build_object('enabled', p_enabled));
end;
$$;

create or replace function public.admin_pause_source(p_source text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
	perform private.require_admin();
	if coalesce(btrim(p_source), '') = '' then
		raise exception 'invalid_source';
	end if;
	insert into public.source_pause (source, reason, paused_by)
	values (btrim(p_source), left(v_reason, 500), (select auth.uid()))
	on conflict (source) do update
		set reason = excluded.reason, paused_by = excluded.paused_by;
	perform private.log_admin_action('pause_source', btrim(p_source));
end;
$$;

create or replace function public.admin_resume_source(p_source text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	delete from public.source_pause where source = p_source;
	if found then
		perform private.log_admin_action('resume_source', p_source);
	end if;
end;
$$;

-- The member's data download (spec 10): the admin's own actions, without what or
-- whom they were done to, which can be someone else's account or household.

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
	v_listings jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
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
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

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
		'queue_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.queue_reminder r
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
		'listing', v_listings,
		'message_template', v_templates,
		'share_link', v_share_links
	);
end;
$$;
