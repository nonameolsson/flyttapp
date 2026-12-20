-- An off switch for the AI features and their numbers for admins (spec 9,
-- issue #55 follow-up). The switch stops every AI call at once without
-- touching ANTHROPIC_API_KEY; the app then behaves as if no key were set.

create table public.app_setting (
	-- One row only.
	id boolean primary key default true check (id),
	ai_enabled boolean not null default true,
	updated_at timestamptz not null default now(),
	updated_by uuid references auth.users (id) on delete set null
);

comment on table public.app_setting is
	'App-wide switches set by admins (one row). ai_enabled stops every AI call when false.';

insert into public.app_setting (id) values (true);

alter table public.app_setting enable row level security;
revoke all on public.app_setting from anon, authenticated;
grant select on public.app_setting to service_role;

-- Whether AI may be used. True when the row is missing, so the switch only
-- ever turns AI off.
create function public.ai_switched_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce((select ai_enabled from public.app_setting where id), true);
$$;

revoke all on function public.ai_switched_on() from public, anon;
grant execute on function public.ai_switched_on() to authenticated, service_role;

-- Turns AI on or off. Admins only.
create function public.admin_set_ai_enabled(p_enabled boolean)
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
end;
$$;

revoke all on function public.admin_set_ai_enabled(boolean) from public, anon;
grant execute on function public.admin_set_ai_enabled(boolean) to authenticated;

-- The AI page's numbers: the switch, summaries made lately, and live
-- listings still waiting for one. Counts only. Admins only.
create function public.admin_ai_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	return jsonb_build_object(
		'enabled', public.ai_switched_on(),
		'updated_at', (select updated_at from public.app_setting where id),
		'summaries_24h', (select count(*) from public.listing_summary
			where created_at > now() - interval '24 hours'),
		'summaries_7d', (select count(*) from public.listing_summary
			where created_at > now() - interval '7 days'),
		'summaries_total', (select count(*) from public.listing_summary),
		'pending', (select count(*) from public.listing l
			left join public.listing_summary s on s.listing_id = l.id
			where l.removed_at is null
				and coalesce(l.description, '') <> ''
				and (s.listing_id is null
					or s.text_hash <> public.listing_text_hash(l.title, l.description)))
	);
end;
$$;

revoke all on function public.admin_ai_overview() from public, anon;
grant execute on function public.admin_ai_overview() to authenticated;
