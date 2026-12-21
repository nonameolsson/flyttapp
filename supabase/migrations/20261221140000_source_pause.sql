-- Pausing a listing source from Admin > Hämtning (issue #120, spec 5). When a
-- source breaks, or a site asks us to stop, an admin pauses it here instead
-- of changing code. The hourly fetch and area refreshes skip a paused source
-- and log the run as skipped, so nothing it found is marked removed.

create table public.source_pause (
	-- An adapter's name or a landlord's id, as in scrape_run.source.
	source text primary key check (char_length(source) between 1 and 100),
	reason text check (char_length(reason) <= 500),
	paused_at timestamptz not null default now(),
	paused_by uuid references auth.users (id) on delete set null
);

comment on table public.source_pause is
	'Listing sources an admin paused (issue #120); the fetch skips them. Holds no personal data.';

alter table public.source_pause enable row level security;
revoke all on public.source_pause from anon, authenticated;
-- The fetch reads the paused sources with the secret key.
grant select on public.source_pause to service_role;

-- Why a run was skipped: 'paused' (an admin paused the source) or 'busy' (the
-- source asked us to slow down). Null for runs that ran, and for runs logged
-- before this migration (a skipped one has neither counts nor errors).
alter table public.scrape_run
	add column skipped text check (skipped in ('paused', 'busy'));

comment on column public.scrape_run.skipped is
	'Why the run was skipped: paused (by an admin) or busy (the source asked to slow down).';

-- The paused sources, newest first. Admins only.
create function public.admin_source_pauses()
returns table (source text, reason text, paused_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	return query
		select p.source, p.reason, p.paused_at from public.source_pause p
		order by p.paused_at desc;
end;
$$;

revoke all on function public.admin_source_pauses() from public, anon;
grant execute on function public.admin_source_pauses() to authenticated;

-- Pauses a source, or changes the reason of a paused one. Admins only.
create function public.admin_pause_source(p_source text, p_reason text default null)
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
end;
$$;

revoke all on function public.admin_pause_source(text, text) from public, anon;
grant execute on function public.admin_pause_source(text, text) to authenticated;

-- Lets a paused source run again from the next fetch. Admins only.
create function public.admin_resume_source(p_source text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	delete from public.source_pause where source = p_source;
end;
$$;

revoke all on function public.admin_resume_source(text) from public, anon;
grant execute on function public.admin_resume_source(text) to authenticated;
