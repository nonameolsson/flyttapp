-- Household rating after a viewing (spec 7.15). The score (spec 6) says how
-- well a listing matches on paper; after a viewing each member rates it on
-- their own, 1 to 5 overall and per aspect, and the app shows where the two
-- agree. The rating never feeds into the score or alerts.
--
-- Blind until both have rated: a member sees the other member's values only
-- once they have saved their own, so the first rating does not anchor the
-- second. The table's select policy covers only the member's own row;
-- public.listing_ratings() returns the other member's row, its values only
-- when the caller has rated the same listing.
--
-- Safe to apply while the current app runs: a new table, a new function,
-- private.detach_member() also removes a leaving member's ratings, and
-- public.export_my_data() also returns ratings.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.listing_rating (
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	user_id uuid not null default auth.uid() references public.profile (id) on delete cascade,
	overall smallint check (overall between 1 and 5),
	-- The aspects; the list is kept in src/lib/ratings.ts (RATING_ASPECTS).
	light smallint check (light between 1 and 5),
	layout smallint check (layout between 1 and 5),
	condition smallint check (condition between 1 and 5),
	kitchen_bath smallint check (kitchen_bath between 1 and 5),
	noise smallint check (noise between 1 and 5),
	neighbourhood smallint check (neighbourhood between 1 and 5),
	-- Balcony or garden.
	outdoor smallint check (outdoor between 1 and 5),
	storage smallint check (storage between 1 and 5),
	comment text check (char_length(comment) <= 2000 and not private.has_personnummer(comment)),
	updated_at timestamptz not null default now(),
	primary key (listing_id, user_id),

	-- An empty rating would still count as "rated" and reveal the other's.
	constraint listing_rating_not_empty check (
		num_nonnulls(
			overall, light, layout, condition, kitchen_bath, noise, neighbourhood, outdoor, storage,
			nullif(btrim(comment), '')
		) > 0
	)
);

comment on table public.listing_rating is
	'Each member''s own rating of a listing after a viewing (spec 7.15). Never part of the score.';

create index listing_rating_household_id_idx on public.listing_rating (household_id);
create index listing_rating_user_id_idx on public.listing_rating (user_id);

-- The listing must belong to the rating's household, and updated_at follows
-- every change. Security definer to see the listing whatever RLS allows.
create function private.check_listing_rating()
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
	new.updated_at := now();
	return new;
end;
$$;

revoke all on function private.check_listing_rating() from public;

create trigger listing_rating_check
	before insert or update on public.listing_rating
	for each row execute function private.check_listing_rating();

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- The household's ratings of the given listings: the caller's own row, and
-- the other member's row with its values only when the caller has rated the
-- same listing (`revealed`). Unrevealed rows still say that the other member
-- has rated, so they know it is their turn.
create function public.listing_ratings(p_listings uuid[])
returns table (
	listing_id uuid,
	user_id uuid,
	own boolean,
	revealed boolean,
	overall smallint,
	light smallint,
	layout smallint,
	condition smallint,
	kitchen_bath smallint,
	noise smallint,
	neighbourhood smallint,
	outdoor smallint,
	storage smallint,
	comment text,
	updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
	with rated as (
		select r.*,
			r.user_id = (select auth.uid()) as own,
			r.user_id = (select auth.uid()) or exists (
				select 1 from public.listing_rating mine
				where mine.listing_id = r.listing_id and mine.user_id = (select auth.uid())
			) as revealed
		from public.listing_rating r
		where r.listing_id = any (p_listings)
			and r.household_id = (select private.current_household_id())
	)
	select r.listing_id, r.user_id, r.own, r.revealed,
		case when r.revealed then r.overall end,
		case when r.revealed then r.light end,
		case when r.revealed then r.layout end,
		case when r.revealed then r.condition end,
		case when r.revealed then r.kitchen_bath end,
		case when r.revealed then r.noise end,
		case when r.revealed then r.neighbourhood end,
		case when r.revealed then r.outdoor end,
		case when r.revealed then r.storage end,
		case when r.revealed then r.comment end,
		r.updated_at
	from rated r
	order by r.listing_id, r.own desc;
$$;

revoke all on function public.listing_ratings(uuid[]) from public, anon;
grant execute on function public.listing_ratings(uuid[]) to authenticated;

-- A member who leaves or is removed takes their ratings with them, so a new
-- member does not see them as "the other member's" (see
-- 20261219560000_left_household_notice.sql for the rest).
create or replace function private.detach_member(p_user_id uuid, p_household_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.finance_profile where user_id = p_user_id;
	delete from public.housing_queue where user_id = p_user_id and household_id = p_household_id;
	delete from public.listing_rating where user_id = p_user_id and household_id = p_household_id;
	delete from public.alert a
		using public.listing l
		where a.listing_id = l.id and a.user_id = p_user_id and l.household_id = p_household_id;
	delete from public.reminder r
		using public.listing l
		where r.listing_id = l.id and r.user_id = p_user_id and l.household_id = p_household_id;
	update public.profile set
		household_id = null,
		left_household_name = (select name from public.household where id = p_household_id),
		left_household_reason = p_reason,
		left_household_at = now()
		where id = p_user_id and household_id = p_household_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.listing_rating enable row level security;

revoke all on public.listing_rating from anon, authenticated;

-- Select is needed for upserts (on conflict) and returning rows; the policy
-- keeps it to the member's own rows.
grant select, delete on public.listing_rating to authenticated;
grant insert (
	listing_id, overall, light, layout, condition, kitchen_bath, noise, neighbourhood, outdoor,
	storage, comment
) on public.listing_rating to authenticated;
grant update (
	listing_id, overall, light, layout, condition, kitchen_bath, noise, neighbourhood, outdoor,
	storage, comment
) on public.listing_rating to authenticated;

create policy "Members can read their own ratings"
	on public.listing_rating for select to authenticated
	using (user_id = (select auth.uid()));

create policy "Members can add their own ratings"
	on public.listing_rating for insert to authenticated
	with check (
		user_id = (select auth.uid())
		and household_id = (select private.current_household_id())
	);

create policy "Members can change their own ratings"
	on public.listing_rating for update to authenticated
	using (user_id = (select auth.uid()))
	with check (
		user_id = (select auth.uid())
		and household_id = (select private.current_household_id())
	);

create policy "Members can remove their own ratings"
	on public.listing_rating for delete to authenticated
	using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261219550000_housing_queues.sql), plus "listing_rating"
-- under each listing: the user's own rating, and the other member's (as
-- "other member") only where the user has rated too, as in the app.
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
	v_listings jsonb := '[]';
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
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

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
		'notification', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.notification n
			where n.user_id = v_user_id
		),
		'app_admin', exists (select 1 from public.app_admin a where a.user_id = v_user_id),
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
		'listing', v_listings,
		'message_template', v_templates,
		'share_link', v_share_links
	);
end;
$$;
