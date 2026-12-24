-- Warning signs of a rental scam (issue #298, spec 7.9). The fixed rules are
-- worked out when a page is loaded and are not stored; this table holds what
-- members decide: a flag of their own with a reason, or a sign they have looked
-- into ("sign" is its key, src/lib/listings/warning-signs.ts).
--
-- Safe to apply while the current app runs: a new table, public.export_my_data()
-- also returns it, and pending_alerts() and pending_digests() give one more key
-- per listing, which the old app ignores.

create table public.scam_flag (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- A dismissed sign's key; null for a flag by hand.
	sign text check (char_length(sign) between 1 and 300 and not private.has_personnummer(sign)),
	-- Why a member flagged the home; null for a dismissal.
	reason text check (
		char_length(btrim(reason)) between 1 and 500 and not private.has_personnummer(reason)
	),
	-- Null once that account is deleted.
	created_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	check ((sign is null) <> (reason is null))
);

comment on table public.scam_flag is
	'What a household decided about a listing''s warning signs (spec 7.9): its own flag, or a sign looked into.';

-- One flag per home, and each sign dismissed once. A null sign is a flag.
create unique index scam_flag_flag_idx on public.scam_flag (listing_id) where sign is null;
create unique index scam_flag_sign_idx on public.scam_flag (listing_id, sign) where sign is not null;
create index scam_flag_listing_id_idx on public.scam_flag (listing_id);
create index scam_flag_household_id_idx on public.scam_flag (household_id);
create index scam_flag_created_by_idx on public.scam_flag (created_by);

-- The listing must belong to the household. Security definer to see the
-- listing whatever RLS allows.
create function private.check_scam_flag()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if not exists (
		select 1 from public.listing l
		where l.id = new.listing_id and l.household_id = new.household_id
	) then
		raise exception 'listing_not_in_household' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.check_scam_flag() from public;

create trigger scam_flag_check
	before insert on public.scam_flag
	for each row execute function private.check_scam_flag();

alter table public.scam_flag enable row level security;

revoke all on public.scam_flag from anon, authenticated;

-- A row is added or removed, never changed.
grant select, delete on public.scam_flag to authenticated;
grant insert (listing_id, sign, reason) on public.scam_flag to authenticated;
-- The alerts and the digest read it with the service role.
grant select on public.scam_flag to service_role;

create policy "Members can read their household's scam flags"
	on public.scam_flag for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can flag their household's listings"
	on public.scam_flag for insert to authenticated
	with check (household_id = (select private.current_household_id()));

create policy "Members can remove their household's scam flags"
	on public.scam_flag for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- Alerts and the digest
-- ---------------------------------------------------------------------------

-- As after 20261223100046_queue_homes_in_alerts.sql, plus "scam_flags", so a
-- push can say what the home's page says.

create or replace function public.pending_alerts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(recipient), '[]'::jsonb)
	from (
		select jsonb_build_object(
			'user_id', p.id,
			'language', p.language,
			'preferences', to_jsonb(up),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'listings', listings.list,
			'areas', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'name', a.name, 'center_lat', a.center_lat, 'center_lng', a.center_lng
				) order by a.created_at), '[]'::jsonb)
				from public.search_area a
				where a.household_id = p.household_id
			)
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select
				jsonb_agg(jsonb_build_object(
					'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
				)) as list,
				min(s.created_at) as since
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', l.id, 'title', l.title, 'description', l.description,
				'address', l.address, 'area', l.area, 'lat', l.lat, 'lng', l.lng,
				'rooms', l.rooms, 'rent_sek', l.rent_sek, 'utilities_sek', l.utilities_sek,
				'balcony', l.balcony, 'garden', l.garden, 'build_year', l.build_year,
				'renovation_year', l.renovation_year, 'available_from', l.available_from,
				'first_seen_at', l.first_seen_at,
				'contract_type', l.contract_type, 'available_to', l.available_to,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('source', ls.source, 'posted_at', ls.posted_at)), '[]'::jsonb)
					from public.listing_source ls
					where ls.listing_id = l.id
				),
				'scam_flags', (
					select coalesce(jsonb_agg(jsonb_build_object('sign', sf.sign)), '[]'::jsonb)
					from public.scam_flag sf
					where sf.listing_id = l.id
				)
			) order by l.first_seen_at) as list
			from public.listing l
			where l.household_id = p.household_id
				and l.created_by is null
				and l.removed_at is null
				and not l.alerts_skipped
				and l.first_seen_at >= greatest(
					now() - interval '3 days',
					coalesce(subs.since, p.created_at),
					coalesce(up.instant_alerts_from, '-infinity'::timestamptz)
				)
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				and not exists (
					select 1 from public.alert a where a.listing_id = l.id and a.user_id = p.id
				)
		) listings
		where p.household_id is not null
			and up.digest_mode <> 'only'
			and not up.alerts_paused
			and listings.list is not null
	) recipients;
$$;

create or replace function public.pending_digests()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(recipient), '[]'::jsonb)
	from (
		select jsonb_build_object(
			'user_id', p.id,
			'language', p.language,
			'slot_at', slot.at,
			'since', since.at,
			'preferences', to_jsonb(up),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'listings', coalesce(listings.list, '[]'::jsonb),
			'areas', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'name', a.name, 'center_lat', a.center_lat, 'center_lng', a.center_lng
				) order by a.created_at), '[]'::jsonb)
				from public.search_area a
				where a.household_id = p.household_id
			)
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select coalesce(
				(select z.name from pg_catalog.pg_timezone_names z where z.name = up.time_zone),
				'Europe/Stockholm'
			) as name
		) zone
		cross join lateral (
			select (now() at time zone zone.name) as local
		) here
		-- The latest digest time that has passed: today's, or yesterday's
		-- before today's has come.
		cross join lateral (
			select (
				(case when here.local::time >= up.digest_time
					then here.local::date else here.local::date - 1 end
				) + up.digest_time
			) at time zone zone.name as at
		) slot
		cross join lateral (
			select greatest(
				(select max(d.created_at) from public.digest d where d.user_id = p.id),
				now() - interval '2 days'
			) as at
		) since
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)) as list
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', l.id, 'title', l.title, 'description', l.description,
				'address', l.address, 'area', l.area, 'lat', l.lat, 'lng', l.lng,
				'rooms', l.rooms, 'rent_sek', l.rent_sek, 'utilities_sek', l.utilities_sek,
				'balcony', l.balcony, 'garden', l.garden, 'build_year', l.build_year,
				'renovation_year', l.renovation_year, 'available_from', l.available_from,
				'first_seen_at', l.first_seen_at,
				'contract_type', l.contract_type, 'available_to', l.available_to,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('source', ls.source, 'posted_at', ls.posted_at)), '[]'::jsonb)
					from public.listing_source ls
					where ls.listing_id = l.id
				),
				'scam_flags', (
					select coalesce(jsonb_agg(jsonb_build_object('sign', sf.sign)), '[]'::jsonb)
					from public.scam_flag sf
					where sf.listing_id = l.id
				)
			) order by l.first_seen_at) as list
			from public.listing l
			where l.household_id = p.household_id
				and l.created_by is null
				and l.removed_at is null
				and not l.alerts_skipped
				and l.first_seen_at >= since.at
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
		) listings
		where p.household_id is not null
			and up.digest_mode <> 'off'
			and not up.alerts_paused
			and not exists (
				select 1 from public.digest d where d.user_id = p.id and d.slot_at >= slot.at
			)
	) recipients;
$$;

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261223093620_shortlists.sql), plus "scam_flag" under each
-- listing.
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
