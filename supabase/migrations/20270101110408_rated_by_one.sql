-- A viewing only one of the two went to (spec 7.15, 7.4, issue #407).
--
-- A member who was not there says so in place of rating, and then sees the
-- other's rating: a row in listing_rating without values, with `not_there`.
-- Rating the home later takes it back. The blindness stays: until a member has
-- rated or said so, listing_ratings() gives them no values of the other's.
--
-- And a member is told when the other has rated a home. What is to be told
-- waits in public.rating_notice, like status_notice and opinion_notice.
--
-- Safe to apply while the current app runs: a new column with a default, a
-- check that only widens, a new column last in what listing_ratings() returns,
-- and a queue that the running app neither reads nor empties (the next app's
-- hourly run does). Nobody has said "not there" before the new app is live.

alter table public.listing_rating
	add column not_there boolean not null default false,
	drop constraint listing_rating_not_empty,
	-- An empty rating would reveal the other's without having said anything.
	add constraint listing_rating_not_empty check (
		not_there = (
			num_nonnulls(
				overall, light, layout, condition, kitchen_bath, noise, neighbourhood, outdoor, storage,
				nullif(btrim(comment), '')
			) = 0
		)
	);

comment on column public.listing_rating.not_there is
	'The member was not at the viewing: no values, and they see the other member''s rating (spec 7.15).';

grant insert (not_there), update (not_there) on public.listing_rating to authenticated;

-- As before, with `not_there`, which is never hidden: a member who was there
-- must know that nobody else's rating is coming.
drop function public.listing_ratings(uuid[]);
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
	updated_at timestamptz,
	not_there boolean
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
		r.updated_at,
		r.not_there
	from rated r
	order by r.listing_id, r.own desc;
$$;

revoke all on function public.listing_ratings(uuid[]) from public, anon;
grant execute on function public.listing_ratings(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Telling the other member
-- ---------------------------------------------------------------------------

create table public.rating_notice (
	listing_id uuid not null references public.listing (id) on delete cascade,
	-- Who is to be told that the other member has rated the home.
	user_id uuid not null references public.profile (id) on delete cascade,
	created_at timestamptz not null default clock_timestamp(),
	primary key (listing_id, user_id)
);

comment on table public.rating_notice is
	'Ratings a member has not been told of yet; deleted once they are (spec 7.4). Never the values.';

create index rating_notice_user_id_idx on public.rating_notice (user_id);

-- Only the server reads and clears the queue; it holds ids for minutes, so it
-- is not part of export_my_data() (the ratings and what was sent are).
alter table public.rating_notice enable row level security;
revoke all on public.rating_notice from anon, authenticated;
grant select, insert, update, delete on public.rating_notice to service_role;

-- A home's first rating by a member is news to the other; a changed one is not.
-- Whoever rates, or says they were not there, sees the other's rating on the
-- page, so there is nothing left to tell them.
create function private.queue_rating_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.rating_notice n
		where n.listing_id = new.listing_id and n.user_id = new.user_id;
	if new.not_there or (tg_op = 'UPDATE' and not old.not_there) then
		return null;
	end if;
	insert into public.rating_notice (listing_id, user_id)
		select new.listing_id, p.id from public.profile p
			where p.household_id = new.household_id and p.id <> new.user_id
		on conflict (listing_id, user_id) do update set created_at = excluded.created_at;
	return null;
end;
$$;

revoke all on function private.queue_rating_notice() from public;

create trigger listing_rating_notice
	after insert or update on public.listing_rating
	for each row execute function private.queue_rating_notice();

-- Everything the server needs to tell members, as one JSON array with an
-- entry per member:
--   { user_id, language, preferences: {...}, subscriptions: [...],
--     items: [{ created_at, listing: {...}, other_name, mine }] }
-- `mine` is what the member has said themselves: rated, not_there or null. The
-- values are never here. A rating waits until it is 15 seconds old, counted
-- from its last change. Left out: a rating removed since, hidden homes, homes
-- that came to nothing or are signed, and what is older than three days.
-- `p_listing` limits it to one listing.
create function public.pending_rating_notices(p_listing uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'user_id', p.id,
		'language', p.language,
		'preferences', jsonb_build_object(
			'quiet_hours_start', up.quiet_hours_start,
			'quiet_hours_end', up.quiet_hours_end,
			'time_zone', up.time_zone,
			'notify_status_changes', up.notify_status_changes
		),
		'subscriptions', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth
			)), '[]'::jsonb)
			from public.push_subscription d
			where d.user_id = p.id
		),
		'items', items.list
	)), '[]'::jsonb)
	from public.profile p
	join public.user_preferences up on up.user_id = p.id
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'created_at', n.created_at,
			'listing', jsonb_build_object(
				'id', l.id, 'title', l.title, 'address', l.address, 'area', l.area,
				'rent_sek', l.rent_sek, 'rooms', l.rooms
			),
			'other_name', who.display_name,
			'mine', case when mine.not_there then 'not_there' when not mine.not_there then 'rated' end
		) order by n.created_at) as list
		from public.rating_notice n
		join public.listing l on l.id = n.listing_id and l.household_id = p.household_id
		join public.listing_rating theirs
			on theirs.listing_id = n.listing_id and theirs.user_id <> n.user_id
			and not theirs.not_there
		join public.profile who on who.id = theirs.user_id
		left join public.listing_rating mine
			on mine.listing_id = n.listing_id and mine.user_id = n.user_id
		where n.user_id = p.id
			and (p_listing is null or n.listing_id = p_listing)
			and n.created_at > now() - interval '3 days'
			and theirs.updated_at <= now() - interval '15 seconds'
			and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
			and coalesce((
				select s.status from public.listing_status s
				where s.listing_id = l.id
				order by s.changed_at desc
				limit 1
			), 'new') not in ('rejected', 'declined', 'signed')
	) items
	where items.list is not null;
$$;

revoke all on function public.pending_rating_notices(uuid) from public, anon, authenticated;
grant execute on function public.pending_rating_notices(uuid) to service_role;

-- The in-app list: that the other member has rated a home.
alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change', 'listing_change', 'note',
			'answer', 'follow_up', 'question', 'opinion', 'rating'
		)
	);
