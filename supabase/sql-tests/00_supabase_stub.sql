-- A minimal stand-in for the parts of a Supabase database that the migrations
-- use, so they can be tested on plain Postgres (see scripts/test-db.sh).
-- Never run this against a real Supabase project.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create table auth.users (
	id uuid primary key default gen_random_uuid(),
	email text,
	created_at timestamptz not null default now(),
	invited_at timestamptz,
	email_confirmed_at timestamptz,
	last_sign_in_at timestamptz
);

-- Same contract as Supabase: the user id comes from the request's JWT claims.
create function auth.uid()
returns uuid
language sql
stable
as $$
	select nullif(
		coalesce(
			current_setting('request.jwt.claim.sub', true),
			current_setting('request.jwt.claims', true)::jsonb ->> 'sub'
		),
		''
	)::uuid;
$$;

grant execute on function auth.uid() to anon, authenticated, service_role;

-- Storage: only the columns the migrations and tests use. The files themselves
-- are outside the database.
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;

create table storage.buckets (
	id text primary key,
	name text not null unique,
	public boolean default false,
	file_size_limit bigint,
	allowed_mime_types text[]
);

create table storage.objects (
	id uuid primary key default gen_random_uuid(),
	bucket_id text references storage.buckets (id),
	name text,
	metadata jsonb,
	unique (bucket_id, name)
);

alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
