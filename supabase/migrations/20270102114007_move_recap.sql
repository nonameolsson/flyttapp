-- The recap of a move: its saved photos in order and a few numbers from the ticks, on a link
-- of its own (issue #436, spec 7.19).
--
-- Safe to apply while the current app runs: a new table and functions, and one more key in
-- export_my_data(), which the app that runs leaves alone.

-- One per move. Turned off by deleting it, so its address never works again.
create table public.move_recap (
	plan_id uuid primary key,
	household_id uuid not null,
	-- 64 hex characters from two random UUIDs: 244 random bits.
	token text not null unique
		default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
	language text not null default 'sv' check (language in ('sv', 'en')),
	greeting text check (
		char_length(greeting) between 1 and 1000 and not private.has_personnummer(greeting)
	),
	-- Picked one by one: a photo saved later is not in it by itself.
	photo_ids uuid[] not null check (cardinality(photo_ids) between 1 and 200),
	cover_id uuid,
	show_numbers boolean not null default true,
	created_by uuid default auth.uid() references auth.users (id) on delete set null,
	created_at timestamptz not null default now(),
	expires_at timestamptz not null,
	-- Opened by someone outside the household: how many times, and when last.
	views integer not null default 0,
	viewed_at timestamptz,
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade
);

comment on table public.move_recap is
	'The link that shows a move''s photos and numbers to those who helped, until it expires or is turned off (spec 7.19).';

create index move_recap_household_id_idx on public.move_recap (household_id);
create index move_recap_created_by_idx on public.move_recap (created_by);

alter table public.move_recap enable row level security;
revoke all on public.move_recap from anon, authenticated;
-- Made and changed by save_move_recap().
grant select, delete on public.move_recap to authenticated;

create policy "Members can read their household's recap"
	on public.move_recap for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can turn off their household's recap"
	on public.move_recap for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- What it shows
-- ---------------------------------------------------------------------------

-- A time as the recap tells it: the clock, and which day of the move, never the date.
create function private.recap_time(p_plan_id uuid, p_at timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'day', (p_at at time zone 'Europe/Stockholm')::date - private.move_first_day(p_plan_id),
		'time', to_char(p_at at time zone 'Europe/Stockholm', 'HH24:MI'),
		'when', case
			when (p_at at time zone 'Europe/Stockholm')::date < private.move_first_day(p_plan_id)
				then 'before'
			when (p_at at time zone 'Europe/Stockholm')::date > private.move_last_day(p_plan_id)
				then 'after'
			else 'move' end
	)
	where p_at is not null;
$$;

revoke all on function private.recap_time(uuid, timestamptz) from public;

-- The numbers, only of what was ticked. One that too few ticks stand behind is null, and so
-- is a time when most was ticked at the new home alone, or outside the days of the move.
create function private.recap_numbers(p_plan_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	with box as (
		select count(*) as total, count(b.in_at) as came,
			count(distinct lower(btrim(b.room))) filter (where b.in_at is not null) as rooms,
			percentile_disc(0.5) within group (order by b.in_at) as half
		from public.moving_box b where b.plan_id = p_plan_id
	), piece as (
		select count(p.in_at) as came, greatest(count(*), (
			select count(*) from public.furniture f
			join public.move_plan mp on mp.household_id = f.household_id
			where mp.id = p_plan_id and f.coming
		)) as total
		from public.moving_piece p where p.plan_id = p_plan_id
	), enough as (
		-- Three out of four, or the number says more about the ticking than about the move.
		select box.came > 0 and box.came * 4 >= box.total * 3 as boxes,
			piece.came > 0 and piece.came * 4 >= piece.total * 3 as pieces
		from box, piece
	), tick as (
		select b.out_at, b.in_at from public.moving_box b, enough
			where b.plan_id = p_plan_id and b.in_at is not null and enough.boxes
		union all
		select p.out_at, p.in_at from public.moving_piece p, enough
			where p.plan_id = p_plan_id and p.in_at is not null and enough.pieces
	), span as (
		select min(out_at) as first, max(in_at) as last,
			count(*) filter (where out_at < in_at) * 4 >= count(*) * 3 as both
		from tick
	), inside as (
		select case when span.both
			and (span.first at time zone 'Europe/Stockholm')::date >= private.move_first_day(p_plan_id)
			then span.first end as first,
			case when (span.last at time zone 'Europe/Stockholm')::date
				<= private.move_last_day(p_plan_id) then span.last end as last
		from span
	)
	select jsonb_build_object(
		'boxes', case when enough.boxes then box.came end,
		'rooms', case when enough.boxes and box.rooms > 0 then box.rooms end,
		'pieces', case when enough.pieces then piece.came end,
		'minutes', case when inside.last - inside.first between interval '1 minute' and interval '1 day'
			then floor(extract(epoch from inside.last - inside.first) / 60)::integer end,
		'first', private.recap_time(p_plan_id, inside.first),
		-- Of a few boxes it says nothing.
		'half', case when enough.boxes and box.came >= 10 and inside.last is not null
			then private.recap_time(p_plan_id, box.half) end,
		'last', private.recap_time(p_plan_id, inside.last)
	)
	from box, piece, enough, inside;
$$;

revoke all on function private.recap_numbers(uuid) from public;

-- The saved photos among those picked, by when they were taken. Every field is named here, so
-- that the page cannot show more: no address, date, name or contents of a box, and nothing
-- about who took or carried what.
create function private.recap_photos(p_plan_id uuid, p_photo_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(
		jsonb_build_object('id', f.id)
			|| coalesce(private.recap_time(p_plan_id, f.taken_at), '{"day": null, "time": null, "when": null}')
		order by f.taken_at nulls last, f.created_at, f.id
	), '[]')
	from public.move_photo f
	where f.plan_id = p_plan_id and f.saved_at is not null and f.uploaded_at is not null
		and (p_photo_ids is null or f.id = any (p_photo_ids));
$$;

revoke all on function private.recap_photos(uuid, uuid[]) from public;

-- All there is to pick from, and the numbers, for the member who is about to share. Null for
-- a move that is not the household's.
create function public.preview_move_recap(p_listing_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'photos', private.recap_photos(mp.id, null),
		'numbers', private.recap_numbers(mp.id),
		'all_boxes', (select count(*) from public.moving_box b where b.plan_id = mp.id)
	)
	from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = private.current_household_id();
$$;

revoke all on function public.preview_move_recap(uuid) from public, anon;
grant execute on function public.preview_move_recap(uuid) to authenticated;

-- Makes the recap, or changes it at the same address. It lasts for 30 days from when it was
-- made, and again when a member asks for it or when it had ended.
create function public.save_move_recap(
	p_listing_id uuid, p_photo_ids uuid[], p_cover_id uuid, p_greeting text, p_language text,
	p_show_numbers boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_plan public.move_plan;
	v_photos uuid[];
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	select * into v_plan from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = private.current_household_id();
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	if p_language is null or p_language not in ('sv', 'en')
		or char_length(btrim(coalesce(p_greeting, ''))) > 1000
		or private.has_personnummer(coalesce(p_greeting, ''))
	then
		raise exception 'invalid_recap' using errcode = 'P0001';
	end if;
	-- Only those that are still there: one may have been taken back meanwhile.
	select array_agg(f.id) into v_photos from public.move_photo f
	where f.plan_id = v_plan.id and f.saved_at is not null and f.uploaded_at is not null
		and f.id = any (p_photo_ids);
	if v_photos is null then
		raise exception 'recap_empty' using errcode = 'P0001';
	end if;
	insert into public.move_recap as r (
		plan_id, household_id, language, greeting, photo_ids, cover_id, show_numbers, expires_at
	)
	values (
		v_plan.id, v_plan.household_id, p_language, nullif(btrim(p_greeting), ''), v_photos,
		case when p_cover_id = any (v_photos) then p_cover_id end, coalesce(p_show_numbers, true),
		now() + interval '30 days'
	)
	on conflict (plan_id) do update set
		language = excluded.language,
		greeting = excluded.greeting,
		photo_ids = excluded.photo_ids,
		cover_id = excluded.cover_id,
		show_numbers = excluded.show_numbers,
		expires_at = case when r.expires_at > now() then r.expires_at else excluded.expires_at end;
end;
$$;

revoke all on function public.save_move_recap(uuid, uuid[], uuid, text, text, boolean)
	from public, anon;
grant execute on function public.save_move_recap(uuid, uuid[], uuid, text, text, boolean)
	to authenticated;

-- Thirty days more, from today.
create function public.extend_move_recap(p_listing_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
	update public.move_recap r set expires_at = now() + interval '30 days'
	from public.move_plan mp
	where mp.id = r.plan_id and mp.listing_id = p_listing_id
		and r.household_id = private.current_household_id();
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
end;
$$;

revoke all on function public.extend_move_recap(uuid) from public, anon;
grant execute on function public.extend_move_recap(uuid) to authenticated;

-- What the link shows, for anyone holding the token. Null when it is unknown, has ended or
-- is turned off. Counts the view, unless a member opens it or a link preview does (p_log false).
create function public.shared_move_recap(p_token text, p_log boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_recap public.move_recap;
begin
	if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
		return null;
	end if;
	select * into v_recap from public.move_recap r where r.token = p_token and r.expires_at > now();
	if not found then
		return null;
	end if;
	if p_log and private.current_household_id() is distinct from v_recap.household_id then
		update public.move_recap set views = views + 1, viewed_at = now()
		where plan_id = v_recap.plan_id;
	end if;
	return jsonb_build_object(
		'language', v_recap.language,
		'greeting', v_recap.greeting,
		'expires_at', v_recap.expires_at,
		'photos', private.recap_photos(v_recap.plan_id, v_recap.photo_ids),
		'cover', v_recap.cover_id,
		'numbers', case when v_recap.show_numbers then private.recap_numbers(v_recap.plan_id) end
	);
end;
$$;

revoke all on function public.shared_move_recap(text, boolean) from public;
grant execute on function public.shared_move_recap(text, boolean) to anon, authenticated;

-- The files of a photo on a recap that works. Only the app's server may ask.
create function public.shared_recap_photo(p_token text, p_photo uuid)
returns table (path text, small_path text)
language sql
stable
security definer
set search_path = ''
as $$
	select f.path, f.small_path
	from public.move_recap r
	join public.move_photo f on f.plan_id = r.plan_id
	where r.token = p_token and r.expires_at > now()
		and f.id = p_photo and f.id = any (r.photo_ids)
		and f.saved_at is not null and f.uploaded_at is not null;
$$;

revoke all on function public.shared_recap_photo(text, uuid) from public, anon, authenticated;
grant execute on function public.shared_recap_photo(text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- The member's data download (spec 10)
-- ---------------------------------------------------------------------------

-- Same as before (20270102090701_move_photos.sql), plus "move_recap" under each moving plan.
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
					-- The recap's link without its token.
					'move_recap', (
						select private.export_row(
								to_jsonb(rc), v_user_id, array['household_id', 'plan_id', 'token'],
								array['created_by']
							)
						from public.move_recap rc
						where rc.plan_id = mp.id and rc.household_id = v_household_id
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
