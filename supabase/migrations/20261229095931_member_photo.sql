-- A photo of each member in the landlord summary (spec 7.5).
--
-- One small JPEG per member, made in the browser, kept as base64 in the
-- database rather than in Storage: the summary's functions return it with the
-- other chosen fields, so a revoked link shows no photo, and a photo that is
-- removed, or whose member leaves or deletes their account, is gone at once.
-- The landlord sees it only when the new field group `photo` is chosen; stored
-- field lists are not changed, so an existing link and a saved default show
-- exactly what they did before.
--
-- Safe to apply while the current app runs: a new table, wider checks that
-- every current row passes, a new trigger, and replaced
-- private.summary_payload() and public.export_my_data() with the same
-- signatures.

create table public.member_photo (
	user_id uuid primary key references public.profile (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- '/9j/' is how every JPEG starts in base64. About 300 kB of picture.
	photo text not null
		check (char_length(photo) <= 400000 and photo ~ '^/9j/[A-Za-z0-9+/]+={0,2}$')
);

comment on table public.member_photo is
	'A photo of a household member for the landlord summary (spec 7.5), a base64 JPEG. Never an ID document.';

create index member_photo_household_id_idx on public.member_photo (household_id);

alter table public.member_photo enable row level security;
revoke all on public.member_photo from anon, authenticated;

-- As finance_profile: shared within the household, so either member can add,
-- change and remove both photos.
grant select, delete on public.member_photo to authenticated;
grant insert (user_id, photo) on public.member_photo to authenticated;
grant update (photo) on public.member_photo to authenticated;

create policy "Members can see their household's photos"
	on public.member_photo for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add photos of their household's members"
	on public.member_photo for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and private.is_household_member(user_id)
	);

create policy "Members can change their household's photos"
	on public.member_photo for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can remove their household's photos"
	on public.member_photo for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- A member who leaves takes the photo along, as the rest of their finances.
create function private.remove_leaving_member_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.member_photo where user_id = old.id;
	return null;
end;
$$;

revoke all on function private.remove_leaving_member_photo() from public;

create trigger profile_remove_photo_on_leaving
	after update of household_id on public.profile
	for each row
	when (old.household_id is not null and old.household_id is distinct from new.household_id)
	execute function private.remove_leaving_member_photo();

-- The new field group.
alter table public.household
	drop constraint household_summary_fields_check,
	add constraint household_summary_fields_check check (
		cardinality(summary_fields) between 1 and 15
		and summary_fields <@ array[
			'names', 'employment', 'income', 'ratio', 'savings', 'savings_range',
			'housing', 'references', 'pets_smoking', 'intro', 'documents',
			'contact', 'household_size', 'move_in', 'photo'
		]
		and not summary_fields @> array['savings', 'savings_range']
	);

alter table public.share_link
	drop constraint share_link_fields_check,
	add constraint share_link_fields_check check (
		cardinality(fields) between 1 and 15
		and fields <@ array[
			'names', 'employment', 'income', 'ratio', 'savings', 'savings_range',
			'housing', 'references', 'pets_smoking', 'intro', 'documents',
			'contact', 'household_size', 'move_in', 'photo'
		]
		and not fields @> array['savings', 'savings_range']
	);

-- Same as before (20261222175827_summary_contact_household_move_in.sql), plus
-- each member's photo when its group is chosen.
create or replace function private.summary_payload(p_household_id uuid, p_fields text[], p_rent integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	with members as (
		select p.id as member_id, p.display_name, p.created_at, p.phone, p.email, p.share_email, f.*
		from public.profile p
		left join public.finance_profile f on f.user_id = p.id
		where p.household_id = p_household_id
	),
	totals as (
		select sum(monthly_income) as income, sum(savings) as savings from members
	)
	select jsonb_strip_nulls(jsonb_build_object(
		'fields', to_jsonb(p_fields),
		'household', case when 'names' = any(p_fields) then h.name end,
		'introduction', case when 'intro' = any(p_fields) then nullif(btrim(h.summary_intro), '') end,
		'combined_income', case when 'income' = any(p_fields) then t.income end,
		'rent_sek', case when 'ratio' = any(p_fields) then p_rent end,
		'rent_to_income', case
			when 'ratio' = any(p_fields) and p_rent is not null and t.income > 0
			then round(p_rent::numeric / t.income, 4)
		end,
		'combined_savings', case when 'savings' = any(p_fields) then t.savings end,
		'combined_savings_band', case
			when 'savings_range' = any(p_fields) then private.savings_band(t.savings)
		end,
		'adults', case
			when 'household_size' = any(p_fields)
			then coalesce(h.adults::integer, (select count(*)::integer from members))
		end,
		'children', case when 'household_size' = any(p_fields) then h.children end,
		'move_in', case when 'move_in' = any(p_fields) then (
			select max(u.target_move_in)
			from members m
			join public.user_preferences u on u.user_id = m.member_id
		) end,
		'members', coalesce((
			select jsonb_agg(jsonb_build_object(
				'name', case when 'names' = any(p_fields) then nullif(btrim(m.display_name), '') end,
				'photo', case when 'photo' = any(p_fields) then (
					select mp.photo from public.member_photo mp
					where mp.user_id = m.member_id and mp.household_id = p_household_id
				) end,
				'phone', case when 'contact' = any(p_fields) then m.phone end,
				'email', case when 'contact' = any(p_fields) and m.share_email then m.email end,
				'employer', case when 'employment' = any(p_fields) then m.employer end,
				'position', case when 'employment' = any(p_fields) then m.position end,
				'employment_type', case when 'employment' = any(p_fields) then m.employment_type end,
				'employment_start', case when 'employment' = any(p_fields) then m.employment_start end,
				'monthly_income', case when 'income' = any(p_fields) then m.monthly_income end,
				'savings', case when 'savings' = any(p_fields) then m.savings end,
				'savings_band', case
					when 'savings_range' = any(p_fields) then private.savings_band(m.savings)
				end,
				'current_housing', case when 'housing' = any(p_fields) then m.current_housing end,
				'reference_info', case when 'references' = any(p_fields) then m.reference_info end,
				'pets', case when 'pets_smoking' = any(p_fields) then m.pets end,
				'smoking', case when 'pets_smoking' = any(p_fields) then m.smoking end,
				'documents', case when 'documents' = any(p_fields) then (
					select jsonb_agg(
						jsonb_build_object('item', c.item, 'ready_on', c.ready_on)
						order by array_position(
							array['id', 'employment_certificate', 'income_proof', 'references',
								'credit_check', 'previous_landlord'],
							c.item
						)
					)
					from public.application_check c
					where c.user_id = m.member_id and c.household_id = p_household_id and c.ready
				) end
			) order by m.created_at, m.member_id)
			from members m
		), '[]'::jsonb)
	))
	from public.household h, totals t
	where h.id = p_household_id;
$$;

-- Same as before (20261224160028_signing_check.sql), plus the member's own photo.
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
		-- The member's own photo for landlords, as base64.
		'member_photo', (
			select private.export_row(to_jsonb(mp), v_user_id, array['user_id', 'household_id'])
			from public.member_photo mp
			where mp.user_id = v_user_id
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
