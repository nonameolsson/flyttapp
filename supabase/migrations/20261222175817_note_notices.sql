-- Telling the other member about a new note (issue #221, spec 7.3, 7.4).
--
-- Works like the status notices: a trigger queues each note a member writes
-- for the household's other member in public.note_notice, and the app sends it
-- once it has settled. Notes the app writes itself (a sent message, a
-- landlord's reply) are marked written_by_app and not queued.
--
-- A note from a viewing waits until the member has left the checklist or been
-- quiet for ten minutes, and a spoken impression keeps its text from a member
-- who has not rated the home yet (spec 7.15).
--
-- Safe to apply while the current app runs: three columns with defaults, one new
-- table, a trigger that writes only to it, one new function, a nullable column
-- and a check that only widens. Until the new app is live the rows wait.

alter table public.listing_note
	add column written_by_app boolean not null default false;

comment on column public.listing_note.written_by_app is
	'The app wrote the note (a sent message, a landlord''s reply), so the other member is not told of it (spec 7.4).';

alter table public.listing_note
	add column written_during text check (written_during in ('viewing', 'impression'));

comment on column public.listing_note.written_during is
	'Set for a note from the viewing checklist, or a spoken impression after a viewing (spec 7.4, 7.15).';

grant insert (written_by_app, written_during) on public.listing_note to authenticated;

alter table public.user_preferences
	add column notify_notes boolean not null default true;

comment on column public.user_preferences.notify_notes is
	'Whether the member is told when the other member writes a note (spec 7.4).';

-- ---------------------------------------------------------------------------
-- The queue
-- ---------------------------------------------------------------------------

create table public.note_notice (
	-- A removed note takes its notice with it.
	note_id uuid not null references public.listing_note (id) on delete cascade,
	-- Who is to be told.
	user_id uuid not null references public.profile (id) on delete cascade,
	created_at timestamptz not null default clock_timestamp(),
	primary key (note_id, user_id)
);

comment on table public.note_notice is
	'Notes a member has not been told about yet; deleted once they are (spec 7.4).';

create index note_notice_user_id_idx on public.note_notice (user_id);

create function private.queue_note_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	insert into public.note_notice (note_id, user_id)
		select new.id, p.id
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		where p.household_id = new.household_id
			and p.id <> new.author_id
			and up.notify_notes;
	return null;
end;
$$;

revoke all on function private.queue_note_notice() from public;

create trigger listing_note_queue_notice
	after insert on public.listing_note
	for each row when (not new.written_by_app)
	execute function private.queue_note_notice();

-- ---------------------------------------------------------------------------
-- What to send
-- ---------------------------------------------------------------------------

-- Everything the server needs to tell members, as one JSON array with an
-- entry per member:
--   { user_id, language, preferences: {...}, subscriptions: [...],
--     homes: [{ notices: [{ note_id, created_at, body }], listing: {...},
--               author_name }] }
-- One entry per listing, with its notes oldest first. A listing waits until
-- its newest note is 15 seconds old, so one removed at once is never told and
-- several written together are told as one. When the newest is from the
-- viewing checklist it waits ten minutes, unless `p_done` says the writer has
-- left the checklist. The body of a spoken impression is null until the member
-- has rated the home themselves. Hidden listings are left out, and after three
-- days a note is no longer news. `p_listing` limits it to one listing.
create function public.pending_note_notices(p_listing uuid default null, p_done boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	with waiting as (
		select n.user_id, l.listing_id,
			jsonb_agg(
				jsonb_build_object(
					'note_id', n.note_id,
					'created_at', n.created_at,
					'body', case
						when l.written_during = 'impression' and not exists (
							select 1 from public.listing_rating r
							where r.listing_id = l.listing_id and r.user_id = n.user_id
						) then null
						else l.body
					end
				)
				order by l.created_at
			) as notices,
			(array_agg(l.author_id order by l.created_at desc))[1] as author_id,
			max(l.created_at) as last_written
		from public.note_notice n
		join public.listing_note l on l.id = n.note_id
		where n.created_at > now() - interval '3 days'
			and (p_listing is null or l.listing_id = p_listing)
		group by n.user_id, l.listing_id
		having max(n.created_at) <= now() - case
			when not p_done
				and (array_agg(l.written_during order by l.created_at desc))[1] = 'viewing'
				then interval '10 minutes'
			else interval '15 seconds'
		end
	)
	select coalesce(jsonb_agg(jsonb_build_object(
		'user_id', p.id,
		'language', p.language,
		'preferences', jsonb_build_object(
			'quiet_hours_start', up.quiet_hours_start,
			'quiet_hours_end', up.quiet_hours_end,
			'time_zone', up.time_zone
		),
		'subscriptions', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth
			)), '[]'::jsonb)
			from public.push_subscription d
			where d.user_id = p.id
		),
		'homes', homes.list
	)), '[]'::jsonb)
	from public.profile p
	join public.user_preferences up on up.user_id = p.id and up.notify_notes
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'notices', w.notices,
			'listing', jsonb_build_object(
				'id', l.id, 'title', l.title, 'address', l.address, 'area', l.area
			),
			'author_name', who.display_name
		) order by w.last_written) as list
		from waiting w
		join public.listing l on l.id = w.listing_id and l.household_id = p.household_id
		left join public.profile who on who.id = w.author_id
		where w.user_id = p.id
			and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
	) homes
	where homes.list is not null;
$$;

revoke all on function public.pending_note_notices(uuid, boolean) from public, anon, authenticated;
grant execute on function public.pending_note_notices(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- The in-app list
-- ---------------------------------------------------------------------------

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change', 'listing_change', 'note'
		)
	);

-- A removed note takes what the list said about it with it.
alter table public.notification
	add column note_id uuid references public.listing_note (id) on delete cascade;

comment on column public.notification.note_id is
	'The note whose text it shows, for note; removed with that note (spec 7.4).';

create index notification_note_id_idx on public.notification (note_id) where note_id is not null;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

-- Only the server reads and clears the queue; it holds ids for minutes, so it
-- is not part of export_my_data() (the notes and what was sent are).
alter table public.note_notice enable row level security;

revoke all on public.note_notice from anon, authenticated;
grant select, insert, update, delete on public.note_notice to service_role;
