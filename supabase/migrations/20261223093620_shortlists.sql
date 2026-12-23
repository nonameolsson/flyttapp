-- Shortlists: a few saved homes on one page that someone outside the household
-- opens with a link and no account (spec 7.3, issue #226). Its token, expiry and
-- revoking follow share_link (spec 7.5), in tables of their own.
--
-- Safe to apply while the current app runs: new tables and functions, and a
-- replaced public.export_my_data() with the same signature.

create table public.shortlist (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null references public.household (id) on delete cascade,
	-- 64 hex characters from two random UUIDs: 244 random bits.
	token text not null unique
		default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
	name text not null check (char_length(name) between 1 and 100),
	greeting text check (char_length(greeting) <= 1000),
	language text not null default 'sv' check (language in ('sv', 'en')),
	created_by uuid default auth.uid() references auth.users (id) on delete set null,
	created_at timestamptz not null default now(),
	expires_at timestamptz not null,
	revoked_at timestamptz
);

comment on table public.shortlist is
	'A link that shows chosen homes to someone outside the household until it expires or is revoked (spec 7.3).';

create index shortlist_household_id_idx on public.shortlist (household_id, created_at desc);

create table public.shortlist_listing (
	shortlist_id uuid not null references public.shortlist (id) on delete cascade,
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null references public.household (id) on delete cascade,
	position smallint not null,
	primary key (shortlist_id, listing_id)
);

create index shortlist_listing_listing_idx on public.shortlist_listing (listing_id);
create index shortlist_listing_household_idx on public.shortlist_listing (household_id);

create table public.shortlist_view (
	id bigint generated always as identity primary key,
	shortlist_id uuid not null references public.shortlist (id) on delete cascade,
	household_id uuid not null references public.household (id) on delete cascade,
	viewed_at timestamptz not null default now()
);

comment on table public.shortlist_view is
	'Each time a shortlist was opened by someone outside the household (spec 10). Time only.';

create index shortlist_view_shortlist_idx on public.shortlist_view (shortlist_id, viewed_at desc);
create index shortlist_view_household_idx on public.shortlist_view (household_id);

-- ---------------------------------------------------------------------------
-- Making and reading a list
-- ---------------------------------------------------------------------------

-- A new list of the household's own homes, in the order given. One call, so a
-- list is never left without its homes.
create function public.create_shortlist(
	p_name text,
	p_greeting text,
	p_days integer,
	p_language text,
	p_listing_ids uuid[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
	v_name text := btrim(coalesce(p_name, ''));
	v_count integer;
	v_id uuid;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;
	v_count := coalesce(cardinality(p_listing_ids), 0);
	if v_count < 1 or v_count > 20
		or p_days is null or p_days < 1 or p_days > 90
		or v_name = ''
		or v_count <> (select count(distinct x) from unnest(p_listing_ids) x)
	then
		raise exception 'invalid_shortlist' using errcode = 'P0001';
	end if;
	if v_count <> (
		select count(*) from public.listing l
		where l.id = any(p_listing_ids) and l.household_id = v_household_id
	) then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	insert into public.shortlist (household_id, name, greeting, language, expires_at)
	values (
		v_household_id, v_name, nullif(btrim(p_greeting), ''), p_language,
		now() + make_interval(days => p_days)
	)
	returning id into v_id;

	insert into public.shortlist_listing (shortlist_id, listing_id, household_id, position)
	select v_id, t.listing_id, v_household_id, t.position
	from unnest(p_listing_ids) with ordinality as t(listing_id, position);

	return v_id;
end;
$$;

revoke all on function public.create_shortlist(text, text, integer, text, uuid[]) from public, anon;
grant execute on function public.create_shortlist(text, text, integer, text, uuid[]) to authenticated;

-- What the link shows, for anyone holding the token. Every field is named here,
-- so a page cannot show more: no title or description (a pasted home's can be
-- the pasted text), score, note, status, rating, photo of the household's own,
-- travel time or finances. Returns null when the token is unknown, expired or
-- revoked. Logs the view, unless a member of the household opens their own link
-- or the app says it is a link preview that fetched it (p_log false).
create function public.shared_shortlist(p_token text, p_log boolean default true)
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
			) order by sl.position)
			from public.shortlist_listing sl
			join public.listing l on l.id = sl.listing_id
			where sl.shortlist_id = v_list.id and l.household_id = v_list.household_id
		), '[]'::jsonb)
	);
end;
$$;

revoke all on function public.shared_shortlist(text, boolean) from public;
grant execute on function public.shared_shortlist(text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.shortlist enable row level security;
alter table public.shortlist_listing enable row level security;
alter table public.shortlist_view enable row level security;

revoke all on public.shortlist, public.shortlist_listing, public.shortlist_view
	from anon, authenticated;

-- Lists are made by create_shortlist(). Members see them, revoke them and
-- delete them; a revoked list cannot be brought back.
grant select, delete on public.shortlist to authenticated;
grant update (revoked_at) on public.shortlist to authenticated;
grant select on public.shortlist_listing, public.shortlist_view to authenticated;

create policy "Members can read their household's shortlists"
	on public.shortlist for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can revoke shortlists"
	on public.shortlist for update to authenticated
	using (
		household_id = (select private.current_household_id())
		and revoked_at is null
	)
	with check (
		household_id = (select private.current_household_id())
		and revoked_at is not null
	);

create policy "Members can delete shortlists"
	on public.shortlist for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can read the homes of their household's shortlists"
	on public.shortlist_listing for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can read views of their household's shortlists"
	on public.shortlist_view for select to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- The member's data download (spec 10)
-- ---------------------------------------------------------------------------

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
	v_move_plans jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
	v_shortlists jsonb := '[]';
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
									array['household_id', 'plan_id'], array['assignee_id', 'home_of']
								) order by mt.due_on, mt.id
							), '[]')
						from public.move_task mt
						where mt.plan_id = mp.id and mt.household_id = v_household_id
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
		'listing', v_listings,
		'move_plan', v_move_plans,
		'message_template', v_templates,
		'share_link', v_share_links,
		'shortlist', v_shortlists
	);
end;
$$;
