-- What the link to one home's page shows (spec 7.3): the parts of the ad, and
-- which of the household's own photos and notes. A photo or a note is picked by
-- itself, so that one added later is never shown to someone who has the link.
--
-- Safe to apply while the current app runs: new columns with defaults, a new
-- function, and a replaced public.shared_shortlist() with the same signature.
-- A link made before shows what it showed.

alter table public.shortlist
	add column parts text[] not null default array['photos', 'facts', 'description', 'ad']
		check (
			array_position(parts, null) is null
			and cardinality(parts) <= 4
			and parts <@ array['photos', 'facts', 'description', 'ad']
		),
	add column photo_ids uuid[] not null default '{}' check (cardinality(photo_ids) <= 40),
	add column note_ids uuid[] not null default '{}' check (cardinality(note_ids) <= 200);

comment on column public.shortlist.parts is
	'What of the ad one home''s page shows. Only read when whole_home.';
comment on column public.shortlist.photo_ids is
	'The household''s own photos on one home''s page (viewing_photo). One since removed is skipped.';
comment on column public.shortlist.note_ids is
	'The household''s own notes on one home''s page (listing_note). One since removed is skipped.';

-- Under "Members can write a working link's greeting": the household's own, not
-- revoked. An id that is not the home's shows nothing, as shared_shortlist() checks.
grant update (parts, photo_ids, note_ids) on public.shortlist to authenticated;

-- Same as before (20261231205640_share_one_home.sql), but one home's page has
-- only the chosen parts, and the photos and notes picked. Every field is still
-- named here. No author or time goes with a note.
create or replace function public.shared_shortlist(p_token text, p_log boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_list public.shortlist;
	-- A list of several homes has no choices: it shows what it always has.
	v_photos boolean;
	v_facts boolean;
	v_description boolean;
	v_ad boolean;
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

	v_photos := not v_list.whole_home or 'photos' = any (v_list.parts);
	v_facts := not v_list.whole_home or 'facts' = any (v_list.parts);
	v_description := 'description' = any (v_list.parts);
	v_ad := not v_list.whole_home or 'ad' = any (v_list.parts);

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
				'available_from', case when v_facts then l.available_from end,
				'gone', l.removed_at is not null,
				'image', case when v_photos then (
					select i.url from public.listing_image i
					where i.listing_id = l.id
					order by i.position, i.url
					limit 1
				) end,
				-- The ad: one still up, and Facebook only when nothing else has it.
				'url', case when v_ad and l.removed_at is null then (
					select s.url from public.listing_source s
					where s.listing_id = l.id and s.removed_at is null and s.url ~* '^https?://'
					order by (s.source = 'facebook'), s.source, s.url
					limit 1
				) end
			) || case when v_list.whole_home then jsonb_build_object(
				'whole', jsonb_build_object(
					'parts', to_jsonb(v_list.parts),
					'images', case when v_photos then (
						select coalesce(jsonb_agg(i.url order by i.position, i.url), '[]')
						from public.listing_image i
						where i.listing_id = l.id
					) else '[]'::jsonb end,
					'description', case when v_description and l.created_by is null and not exists (
						select 1 from public.listing_source s
						where s.listing_id = l.id and s.source in ('manual', 'facebook')
					) then l.description end,
					'contract_type', case when v_facts then l.contract_type else 'unknown' end,
					'available_to', case when v_facts then l.available_to end,
					'closes_at', case when v_facts then l.closes_at end,
					'utilities_sek', case when v_facts then l.utilities_sek end,
					'furnished', case when v_facts then l.furnished end,
					'balcony', case when v_facts then l.balcony end,
					'garden', case when v_facts then l.garden end,
					'build_year', case when v_facts then l.build_year end,
					'renovation_year', case when v_facts then l.renovation_year end,
					-- The household's own, one by one as a member picked them.
					'own_photos', (
						select coalesce(jsonb_agg(p.id order by p.created_at, p.id), '[]')
						from public.viewing_photo p
						where p.id = any (v_list.photo_ids) and p.listing_id = l.id
							and p.household_id = v_list.household_id and p.uploaded_at is not null
					),
					'notes', (
						select coalesce(jsonb_agg(n.body order by n.created_at, n.id), '[]')
						from public.listing_note n
						where n.id = any (v_list.note_ids) and n.listing_id = l.id
							and n.household_id = v_list.household_id
					)
				)
			) else '{}'::jsonb end order by sl.position)
			from public.shortlist_listing sl
			join public.listing l on l.id = sl.listing_id
			where sl.shortlist_id = v_list.id and l.household_id = v_list.household_id
		), '[]'::jsonb)
	);
end;
$$;

-- Where a photo on one home's page is in Storage, while the link works and shows
-- it. Only the server asks, and answers with a link that soon stops working.
create function public.shared_home_photo(p_token text, p_photo uuid)
returns table (path text, small_path text)
language sql
stable
security definer
set search_path = ''
as $$
	select p.path, p.small_path
	from public.shortlist s
	join public.shortlist_listing sl on sl.shortlist_id = s.id
	join public.viewing_photo p on p.listing_id = sl.listing_id
	where s.token = p_token and s.whole_home
		and s.revoked_at is null and s.expires_at > now()
		and p.id = p_photo and p.id = any (s.photo_ids)
		and p.household_id = s.household_id and p.uploaded_at is not null;
$$;

revoke all on function public.shared_home_photo(text, uuid) from public, anon, authenticated;
grant execute on function public.shared_home_photo(text, uuid) to service_role;
