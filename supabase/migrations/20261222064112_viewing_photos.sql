-- Photos taken during a viewing (issue #193, spec 7.15), shared by the
-- household and kept in a private Storage bucket.
--
-- The row comes before the file: Storage takes a file only for a row the
-- member can see, so no file is ever without one. `uploaded_at` says that the
-- file is there. When a row goes, whatever removed it (the member, the
-- listing, the household), its path is queued in `viewing_photo_removal`, and
-- the app removes the file through the Storage API: SQL cannot. Each photo is
-- two files, both made in the browser: the photo and a small one for the grid.
--
-- Safe to apply while the current app runs: new tables and a bucket, one more
-- job_run stage, and public.export_my_data() also returns the photos.

-- ---------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------

create table public.viewing_photo (
	-- Made in the browser, so sending the same photo again adds no second one.
	id uuid primary key,
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- In the bucket; set by the trigger, never by the member.
	path text not null unique,
	small_path text not null unique,
	-- The check it was taken for, as in viewing_check; null for one of the home.
	-- No reference: a check has a row there only once it is marked.
	item text
		check (char_length(btrim(item)) between 1 and 300 and not private.has_personnummer(item)),
	-- Null once that account is deleted: the photo stays with the household.
	uploaded_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	uploaded_at timestamptz
);

comment on table public.viewing_photo is
	'Photos a household took during a viewing (spec 7.15); the files are in the viewing-photos bucket.';

create index viewing_photo_listing_id_idx on public.viewing_photo (listing_id);
create index viewing_photo_household_id_idx on public.viewing_photo (household_id);
create index viewing_photo_uploaded_by_idx on public.viewing_photo (uploaded_by);

-- The files to remove from Storage. Only the server reads it.
create table public.viewing_photo_removal (
	path text primary key,
	removed_at timestamptz not null default now()
);

comment on table public.viewing_photo_removal is
	'Files of removed viewing photos, until the app has removed them from Storage.';

-- The listing must belong to the household, and a listing has room for 40.
create function private.check_viewing_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- Locked, so two phones cannot both take the last place.
	perform 1 from public.listing l
		where l.id = new.listing_id and l.household_id = new.household_id
		for no key update;
	if not found then
		raise exception 'listing_not_in_household' using errcode = 'P0001';
	end if;
	if (select count(*) >= 40 from public.viewing_photo p where p.listing_id = new.listing_id) then
		raise exception 'too_many_photos' using errcode = 'P0001';
	end if;
	new.path := new.household_id || '/' || new.listing_id || '/' || new.id || '.jpg';
	new.small_path := new.household_id || '/' || new.listing_id || '/' || new.id || '-small.jpg';
	-- Sent again after its row was cleared away: the files are wanted after all.
	delete from public.viewing_photo_removal r where r.path in (new.path, new.small_path);
	return new;
end;
$$;

revoke all on function private.check_viewing_photo() from public;

create trigger viewing_photo_check
	before insert on public.viewing_photo
	for each row execute function private.check_viewing_photo();

-- Fires for cascades too: a deleted listing or household queues its photos.
create function private.queue_viewing_photo_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	insert into public.viewing_photo_removal (path) values (old.path), (old.small_path)
	on conflict (path) do nothing;
	return null;
end;
$$;

revoke all on function private.queue_viewing_photo_removal() from public;

create trigger viewing_photo_removal
	after delete on public.viewing_photo
	for each row execute function private.queue_viewing_photo_removal();

alter table public.viewing_photo enable row level security;
alter table public.viewing_photo_removal enable row level security;

revoke all on public.viewing_photo from anon, authenticated;
revoke all on public.viewing_photo_removal from anon, authenticated;

grant select, delete on public.viewing_photo to authenticated;
grant insert (id, listing_id, item) on public.viewing_photo to authenticated;
grant update (uploaded_at) on public.viewing_photo to authenticated;
grant select, delete on public.viewing_photo to service_role;
grant select, insert, delete on public.viewing_photo_removal to service_role;

create policy "Members can see their household's viewing photos"
	on public.viewing_photo for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add viewing photos to their household"
	on public.viewing_photo for insert to authenticated
	with check (household_id = (select private.current_household_id()));

create policy "Members can mark their household's viewing photos as uploaded"
	on public.viewing_photo for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can remove their household's viewing photos"
	on public.viewing_photo for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------

-- Private: a photo is read through a signed link that soon stops working.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('viewing-photos', 'viewing-photos', false, 4194304, array['image/jpeg'])
on conflict (id) do update set
	public = excluded.public,
	file_size_limit = excluded.file_size_limit,
	allowed_mime_types = excluded.allowed_mime_types;

-- Both go by the photo's row, which row-level security keeps to the household.
-- No update or delete policy: a file never changes, and only the app removes it.
create policy "Members can see their household's viewing photo files"
	on storage.objects for select to authenticated
	using (
		bucket_id = 'viewing-photos'
		and exists (
			select 1 from public.viewing_photo p where objects.name in (p.path, p.small_path)
		)
	);

create policy "Members can upload files for their household's viewing photos"
	on storage.objects for insert to authenticated
	with check (
		bucket_id = 'viewing-photos'
		and exists (
			select 1 from public.viewing_photo p where objects.name in (p.path, p.small_path)
		)
	);

-- The hourly run removes the queued files, as a stage of its own (issue #118).
alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'alerts', 'digests', 'reminders', 'queue_reminders',
		'move_reminders', 'vacancy_pages', 'prune_notifications', 'viewing_photos',
		'summaries', 'surroundings'
	));

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261222060049_move_plan.sql), plus "viewing_photo"
-- under each listing.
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
		'share_link', v_share_links
	);
end;
$$;
