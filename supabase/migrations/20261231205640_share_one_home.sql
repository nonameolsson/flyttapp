-- One home's own page, shared by link (spec 7.3): someone outside the household
-- reads about it without an account. It is a shortlist of one, with the same
-- token, expiry, revoking and views, whose page shows more of the ad.
--
-- Safe to apply while the current app runs: a new column with a default, a new
-- function, and a replaced public.shared_shortlist() with the same signature,
-- which answers as before for every list that exists.

alter table public.shortlist add column whole_home boolean not null default false;

comment on column public.shortlist.whole_home is
	'The page of one home, with all the ad''s photos, facts and text (share_home()).';

-- The sender can add a greeting after the link is sent, or change it.
grant update (greeting) on public.shortlist to authenticated;

-- Beside "Members can revoke shortlists", which asks for a revoked row.
create policy "Members can write a working link's greeting"
	on public.shortlist for update to authenticated
	using (
		household_id = (select private.current_household_id())
		and revoked_at is null
	)
	with check (
		household_id = (select private.current_household_id())
		and revoked_at is null
	);

-- The link to one home's page. The home's link that still works is used again
-- and lasts p_days from now, so that sharing twice does not leave two links to
create function public.share_home(
	p_listing_id uuid,
	p_name text,
	p_language text,
	p_days integer
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
	v_id uuid;
	v_token text;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;

	-- Locked, so that both members sharing at once get one link.
	perform 1 from public.listing l
	where l.id = p_listing_id and l.household_id = v_household_id
	for no key update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	update public.shortlist s
	set expires_at = greatest(s.expires_at, now() + make_interval(days => p_days))
	where s.id = (
		select k.id
		from public.shortlist k
		join public.shortlist_listing kl on kl.shortlist_id = k.id
		where kl.listing_id = p_listing_id and k.household_id = v_household_id
			and k.whole_home and k.language = p_language
			and k.revoked_at is null and k.expires_at > now()
			and p_days between 1 and 90
		order by k.created_at desc
		limit 1
	)
	returning s.token into v_token;
	if found then
		return v_token;
	end if;

	-- Checks the name, the days and the language.
	v_id := public.create_shortlist(p_name, null, p_days, p_language, array[p_listing_id]);
	update public.shortlist set whole_home = true where id = v_id returning token into v_token;
	return v_token;
end;
$$;

revoke all on function public.share_home(uuid, text, text, integer) from public, anon;
grant execute on function public.share_home(uuid, text, text, integer) to authenticated;

-- Same as before (20261223093620_shortlists.sql), plus "whole" for one home's own
-- page: what else the ad says. Every field is still named here. A home entered or
-- pasted by a member never gives its text, which can hold what was pasted.
-- Its source tells too, as created_by goes when that member's account does.
create or replace function public.shared_shortlist(p_token text, p_log boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_list public.shortlist;
begin
	if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
		return null;
	end if;

	select * into v_list
	from public.shortlist
	where token = p_token and revoked_at is null and expires_at > now();
	if not found then
		return null;
	end if;

	if p_log and private.current_household_id() is distinct from v_list.household_id then
		insert into public.shortlist_view (shortlist_id, household_id)
		values (v_list.id, v_list.household_id);
	end if;

	return jsonb_build_object(
		'name', v_list.name,
		'greeting', v_list.greeting,
		'language', v_list.language,
		'expires_at', v_list.expires_at,
		'homes', coalesce((
			select jsonb_agg(jsonb_build_object(
				'address', l.address,
				'area', l.area,
				'type', l.type,
				'rooms', l.rooms,
				'size_m2', l.size_m2,
				'rent_sek', l.rent_sek,
				'available_from', l.available_from,
				'gone', l.removed_at is not null,
				'image', (
					select i.url from public.listing_image i
					where i.listing_id = l.id
					order by i.position, i.url
					limit 1
				),
				-- The ad: one still up, and Facebook only when nothing else has it.
				'url', case when l.removed_at is null then (
					select s.url from public.listing_source s
					where s.listing_id = l.id and s.removed_at is null and s.url ~* '^https?://'
					order by (s.source = 'facebook'), s.source, s.url
					limit 1
				) end
			) || case when v_list.whole_home then jsonb_build_object(
				'whole', jsonb_build_object(
					'images', (
						select coalesce(jsonb_agg(i.url order by i.position, i.url), '[]')
						from public.listing_image i
						where i.listing_id = l.id
					),
					'description', case when l.created_by is null and not exists (
						select 1 from public.listing_source s
						where s.listing_id = l.id and s.source in ('manual', 'facebook')
					) then l.description end,
					'contract_type', l.contract_type,
					'available_to', l.available_to,
					'closes_at', l.closes_at,
					'utilities_sek', l.utilities_sek,
					'furnished', l.furnished,
					'balcony', l.balcony,
					'garden', l.garden,
					'build_year', l.build_year,
					'renovation_year', l.renovation_year
				)
			) else '{}'::jsonb end order by sl.position)
			from public.shortlist_listing sl
			join public.listing l on l.id = sl.listing_id
			where sl.shortlist_id = v_list.id and l.household_id = v_list.household_id
		), '[]'::jsonb)
	);
end;
$$;
