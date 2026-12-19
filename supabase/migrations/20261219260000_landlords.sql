-- Local landlords as a catalog in the database (spec 7.10).
--
-- Until now the landlords a household could turn on for a search area were a
-- fixed list in the app's code. They now live in public.landlord, which app
-- admins manage on the admin page. Every member can read the catalog and pick
-- from it per search area (search_area.landlords holds landlord ids, as before).
--
-- A landlord is fetched automatically only when the app has an adapter for
-- its site; the adapter is named by the landlord's id (e.g.
-- simrishamns_bostader). Other landlords are listed with a link to their site
-- so the household knows to check it themselves. Which ids have an adapter is
-- known to the app, not the database.
--
-- Members can suggest a landlord that is missing (name, municipality,
-- website). An admin adds it to the catalog or declines it; the household
-- sees the outcome next to its suggestion.
--
-- Safe to apply while the current app runs: search_area keeps its columns,
-- and Simrishamns Bostäder, the one landlord in use, is added to the catalog
-- with the same id.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.landlord (
	-- Stable id, used in search_area.landlords and as the adapter name.
	id text primary key check (id ~ '^[a-z0-9][a-z0-9_]{1,59}$'),
	name text not null check (char_length(btrim(name)) between 1 and 100),
	-- The municipality (kommun) whose homes the landlord lets.
	municipality text not null check (char_length(btrim(municipality)) between 1 and 100),
	website text check (website ~ '^https?://[^\s]+$' and char_length(website) <= 300),
	created_at timestamptz not null default now()
);

comment on table public.landlord is
	'Local landlords households can turn on per search area (spec 7.10). Managed by app admins.';

create index landlord_municipality_idx on public.landlord (lower(municipality), lower(name));

insert into public.landlord (id, name, municipality, website)
values ('simrishamns_bostader', 'Simrishamns Bostäder', 'Simrishamn', 'https://www.simrishamnsbostader.se');

create table public.landlord_suggestion (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null references public.household (id) on delete cascade,
	suggested_by uuid references public.profile (id) on delete set null,
	name text not null check (char_length(btrim(name)) between 1 and 100),
	municipality text not null check (char_length(btrim(municipality)) between 1 and 100),
	website text check (website ~ '^https?://[^\s]+$' and char_length(website) <= 300),
	status text not null default 'pending' check (status in ('pending', 'added', 'declined')),
	-- The catalog entry made from it, when an admin added it.
	landlord_id text references public.landlord (id) on delete set null,
	created_at timestamptz not null default now(),
	decided_at timestamptz
);

comment on table public.landlord_suggestion is
	'A landlord a household asked to have added to the catalog, and what an admin decided.';

create index landlord_suggestion_household_idx on public.landlord_suggestion (household_id, created_at desc);
create index landlord_suggestion_pending_idx on public.landlord_suggestion (created_at)
	where status = 'pending';

-- ---------------------------------------------------------------------------
-- Search areas only hold landlords from the catalog
-- ---------------------------------------------------------------------------

create function private.check_search_area_landlords()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if exists (
		select 1 from unnest(new.landlords) as l(id)
		where not exists (select 1 from public.landlord where landlord.id = l.id)
	) then
		raise exception 'unknown_landlord' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.check_search_area_landlords() from public;

create trigger search_area_landlords
	before insert or update of landlords on public.search_area
	for each row execute function private.check_search_area_landlords();

-- ---------------------------------------------------------------------------
-- Members: suggesting a landlord
-- ---------------------------------------------------------------------------

create function public.suggest_landlord(p_name text, p_municipality text, p_website text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_household uuid := private.current_household_id();
	v_id uuid;
begin
	if v_household is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;
	if (
		select count(*) from public.landlord_suggestion
		where household_id = v_household and status = 'pending'
	) >= 10 then
		raise exception 'too_many_suggestions' using errcode = 'P0001';
	end if;

	insert into public.landlord_suggestion (household_id, suggested_by, name, municipality, website)
	values (
		v_household, (select auth.uid()), btrim(coalesce(p_name, '')),
		btrim(coalesce(p_municipality, '')), nullif(btrim(coalesce(p_website, '')), '')
	)
	returning id into v_id;
	return v_id;
end;
$$;

revoke all on function public.suggest_landlord(text, text, text) from public, anon;
grant execute on function public.suggest_landlord(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Admins: the catalog and the suggestions
-- ---------------------------------------------------------------------------

-- Adds a landlord, or changes the name, municipality and website of one.
-- The id never changes once areas use it.
create function public.admin_save_landlord(
	p_id text,
	p_name text,
	p_municipality text,
	p_website text,
	p_new boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	if p_new then
		if exists (select 1 from public.landlord where id = p_id) then
			raise exception 'landlord_exists' using errcode = 'P0001';
		end if;
		insert into public.landlord (id, name, municipality, website)
		values (
			p_id, btrim(coalesce(p_name, '')), btrim(coalesce(p_municipality, '')),
			nullif(btrim(coalesce(p_website, '')), '')
		);
	else
		update public.landlord
		set name = btrim(coalesce(p_name, '')),
			municipality = btrim(coalesce(p_municipality, '')),
			website = nullif(btrim(coalesce(p_website, '')), '')
		where id = p_id;
		if not found then
			raise exception 'not_found' using errcode = 'P0002';
		end if;
	end if;
end;
$$;

revoke all on function public.admin_save_landlord(text, text, text, text, boolean) from public, anon;
grant execute on function public.admin_save_landlord(text, text, text, text, boolean) to authenticated;

-- Removes a landlord and turns it off in every search area.
create function public.admin_remove_landlord(p_id text)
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
end;
$$;

revoke all on function public.admin_remove_landlord(text) from public, anon;
grant execute on function public.admin_remove_landlord(text) to authenticated;

-- How many search areas use each landlord, for the admin page.
create function public.admin_landlord_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	return coalesce((
		select jsonb_object_agg(l.id, (
			select count(*) from public.search_area s where l.id = any (s.landlords)
		))
		from public.landlord l
	), '{}'::jsonb);
end;
$$;

revoke all on function public.admin_landlord_usage() from public, anon;
grant execute on function public.admin_landlord_usage() to authenticated;

-- Pending suggestions from every household, oldest first, with the
-- household's name (no member details).
create function public.admin_landlord_suggestions()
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
			'id', s.id, 'name', s.name, 'municipality', s.municipality, 'website', s.website,
			'created_at', s.created_at, 'household', h.name
		) order by s.created_at)
		from public.landlord_suggestion s
		join public.household h on h.id = s.household_id
		where s.status = 'pending'
	), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_landlord_suggestions() from public, anon;
grant execute on function public.admin_landlord_suggestions() to authenticated;

-- Adds a suggested landlord to the catalog (with the admin's corrections) and
-- marks the suggestion added. With p_existing set, links the suggestion to a
-- landlord already in the catalog instead.
create function public.admin_add_suggested_landlord(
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
		perform public.admin_save_landlord(p_id, p_name, p_municipality, p_website, true);
	end if;

	update public.landlord_suggestion
	set status = 'added', landlord_id = p_id, decided_at = now()
	where id = p_suggestion;
end;
$$;

revoke all on function public.admin_add_suggested_landlord(uuid, text, text, text, text, boolean)
	from public, anon;
grant execute on function public.admin_add_suggested_landlord(uuid, text, text, text, text, boolean)
	to authenticated;

create function public.admin_decline_landlord_suggestion(p_suggestion uuid)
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
end;
$$;

revoke all on function public.admin_decline_landlord_suggestion(uuid) from public, anon;
grant execute on function public.admin_decline_landlord_suggestion(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.landlord enable row level security;
alter table public.landlord_suggestion enable row level security;

revoke all on public.landlord, public.landlord_suggestion from anon, authenticated;

-- The catalog is the same for everyone signed in; only admins change it,
-- through the functions above.
grant select on public.landlord to authenticated;

create policy "Members can read the landlord catalog"
	on public.landlord for select to authenticated
	using (true);

-- A household sees its own suggestions; it makes them through suggest_landlord().
grant select, delete on public.landlord_suggestion to authenticated;

create policy "Members can read their household's landlord suggestions"
	on public.landlord_suggestion for select to authenticated
	using (household_id = (select private.current_household_id()));

-- Withdrawing a suggestion that is still pending.
create policy "Members can withdraw pending landlord suggestions"
	on public.landlord_suggestion for delete to authenticated
	using (household_id = (select private.current_household_id()) and status = 'pending');

-- The fetch job reads the catalog with the secret key.
grant select on public.landlord to service_role;
