-- Admin role and the admin page's data (operations, not in the spec's feature
-- list): run a fetch, read fetch and alert history, see every household and
-- its search areas, start a household for a new town, and check the setup.
--
-- An admin is a row in public.app_admin. Nobody can add one through the API;
-- grant the first admin once in the Supabase SQL Editor:
--
--   insert into public.app_admin (user_id) select id from public.profile where email = 'you@example.com';
--
-- Admins do not see other households' listings, statuses, notes or finances.
-- Everything an admin reads or changes across households goes through the
-- admin_* functions below, which check private.is_admin() first. Member
-- queries and policies are unchanged.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.app_admin (
	user_id uuid primary key references public.profile (id) on delete cascade,
	created_at timestamptz not null default now()
);

comment on table public.app_admin is
	'Users who may open the admin page. Added only with SQL; see the migration header.';

create table public.alert_run (
	id uuid primary key default gen_random_uuid(),
	started_at timestamptz not null default now(),
	finished_at timestamptz,
	members integer,
	sent integer,
	held integer,
	failed integer,
	removed_subscriptions integer,
	errors text
);

comment on table public.alert_run is
	'One run of the push alerts after a fetch (spec 7.4), for the admin page. Holds counts only.';

create index alert_run_started_idx on public.alert_run (started_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (select 1 from public.app_admin where user_id = (select auth.uid()));
$$;

revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to authenticated;

create function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	if not private.is_admin() then
		raise exception 'not_admin' using errcode = '42501';
	end if;
end;
$$;

revoke all on function private.require_admin() from public;

-- Whether the signed-in user is an admin; the app shows the admin tab by it.
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select private.is_admin();
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

-- Every household with its members, open invitations, search areas and
-- listing counts. Members are shown by email and name only.
create function public.admin_overview()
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
			'id', h.id,
			'name', h.name,
			'created_at', h.created_at,
			'members', coalesce((
				select jsonb_agg(jsonb_build_object(
					'email', p.email, 'display_name', p.display_name,
					'admin', exists (select 1 from public.app_admin a where a.user_id = p.id)
				) order by p.created_at)
				from public.profile p where p.household_id = h.id
			), '[]'::jsonb),
			'invitations', coalesce((
				select jsonb_agg(jsonb_build_object('email', i.email, 'created_at', i.created_at)
					order by i.created_at)
				from public.household_invitation i
				where i.household_id = h.id and i.accepted_at is null
			), '[]'::jsonb),
			'areas', coalesce((
				select jsonb_agg(jsonb_build_object(
					'id', s.id, 'name', s.name, 'center_lat', s.center_lat,
					'center_lng', s.center_lng, 'qasa_area', s.qasa_area, 'landlords', s.landlords
				) order by s.created_at)
				from public.search_area s where s.household_id = h.id
			), '[]'::jsonb),
			'listings', (
				select count(*) from public.listing l
				where l.household_id = h.id and l.removed_at is null
			),
			'last_listing_at', (
				select max(l.first_seen_at) from public.listing l where l.household_id = h.id
			)
		) order by h.created_at)
		from public.household h
	), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

-- What the database knows about its own setup: the migrations recorded by the
-- Supabase CLI, and the scheduled fetch job with its latest runs. Each part is
-- empty when its schema is missing (as in the local test database).
create function public.admin_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_migrations jsonb := null;
	v_jobs jsonb := '[]'::jsonb;
	v_runs jsonb := '[]'::jsonb;
	v_http jsonb := '[]'::jsonb;
begin
	perform private.require_admin();

	if to_regclass('supabase_migrations.schema_migrations') is not null then
		execute 'select coalesce(jsonb_agg(version order by version), ''[]''::jsonb)
			from supabase_migrations.schema_migrations'
			into v_migrations;
	end if;

	if to_regclass('cron.job') is not null then
		execute $sql$
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', jobid, 'name', jobname, 'schedule', schedule, 'active', active
			) order by jobid), '[]'::jsonb)
			from cron.job
		$sql$ into v_jobs;
	end if;

	if to_regclass('cron.job_run_details') is not null then
		execute $sql$
			select coalesce(jsonb_agg(r order by r.start_time desc), '[]'::jsonb)
			from (
				select jobid as job_id, status, left(return_message, 300) as message,
					start_time, end_time
				from cron.job_run_details
				order by start_time desc nulls last
				limit 10
			) r
		$sql$ into v_runs;
	end if;

	-- pg_net keeps the responses to the job's calls for a few hours. Only the
	-- status is read, never the body.
	if to_regclass('net._http_response') is not null then
		execute $sql$
			select coalesce(jsonb_agg(r order by r.created desc), '[]'::jsonb)
			from (
				select status_code, timed_out, left(error_msg, 300) as error, created
				from net._http_response
				order by created desc
				limit 10
			) r
		$sql$ into v_http;
	end if;

	return jsonb_build_object(
		'migrations', v_migrations,
		'cron_jobs', v_jobs,
		'cron_runs', v_runs,
		'http_responses', v_http
	);
end;
$$;

revoke all on function public.admin_health() from public, anon;
grant execute on function public.admin_health() to authenticated;

-- ---------------------------------------------------------------------------
-- Changing
-- ---------------------------------------------------------------------------

-- Starts a household for someone new (for example in another town) and
-- invites its first member. Returns {household_id, result}: 'joined' when that
-- person already has an account without a household (they are added at once),
-- 'invited' when the app still has to send the invitation email.
create function public.admin_create_household(p_name text, p_email text)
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
		update public.profile set household_id = v_household_id where id = v_existing.id;
		insert into public.household_invitation (household_id, email, invited_by, accepted_at)
		values (v_household_id, v_email, (select auth.uid()), now());
		return jsonb_build_object('household_id', v_household_id, 'result', 'joined');
	end if;

	insert into public.household_invitation (household_id, email, invited_by)
	values (v_household_id, v_email, (select auth.uid()));
	return jsonb_build_object('household_id', v_household_id, 'result', 'invited');
end;
$$;

revoke all on function public.admin_create_household(text, text) from public, anon;
grant execute on function public.admin_create_household(text, text) to authenticated;

-- Removes a household that has no members yet (a mistaken or abandoned start).
-- Its invitations and search areas go with it.
create function public.admin_remove_household(p_household uuid)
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
end;
$$;

revoke all on function public.admin_remove_household(uuid) from public, anon;
grant execute on function public.admin_remove_household(uuid) to authenticated;

-- Adds a search area to any household. The table's checks and the ten-area
-- limit apply as for members.
create function public.admin_add_search_area(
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
	return v_id;
end;
$$;

revoke all on function public.admin_add_search_area(uuid, text, double precision, double precision, text, text[])
	from public, anon;
grant execute on function public.admin_add_search_area(uuid, text, double precision, double precision, text, text[])
	to authenticated;

create function public.admin_remove_search_area(p_area uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	delete from public.search_area where id = p_area;
end;
$$;

revoke all on function public.admin_remove_search_area(uuid) from public, anon;
grant execute on function public.admin_remove_search_area(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.app_admin enable row level security;
alter table public.alert_run enable row level security;

revoke all on public.app_admin, public.alert_run from anon, authenticated;

-- app_admin: no one changes it through the API; an admin can see who the admins are.
grant select on public.app_admin to authenticated;

create policy "Admins can read the admin list"
	on public.app_admin for select to authenticated
	using ((select private.is_admin()));

-- alert_run: written by the fetch endpoint (secret key), read by admins.
grant select on public.alert_run to authenticated;

create policy "Admins can read alert runs"
	on public.alert_run for select to authenticated
	using ((select private.is_admin()));

grant select, insert on public.alert_run to service_role;
