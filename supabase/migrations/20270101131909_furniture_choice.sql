-- What becomes of each piece of furniture in a move (issue #358, spec 7.21, 7.19):
-- it comes along, is sold, given away or thrown out, or is still to buy. A piece
-- that goes, or is to be bought, is also a row on the shared lists: one thing in
-- two places, which triggers here keep the same.
--
-- Safe to apply while the current app runs: the new columns may be empty, and
-- `coming`, which that app reads and writes, is kept in step with the choice.

alter table public.furniture
	-- Null while nobody has decided. 'buy': the household does not own it yet.
	add column choice text check (choice in ('bring', 'sell', 'give', 'throw', 'buy'));

comment on column public.furniture.choice is
	'What becomes of the piece in the move; null is not decided, buy is not owned yet (spec 7.21).';
comment on column public.furniture.coming is
	'Whether the household carries it along. Follows choice, and is false for a piece still to buy.';

grant insert (choice), update (choice) on public.furniture to authenticated;

alter table public.move_item
	-- Set only by the database. What is sold stays on the list when the piece is removed.
	add column furniture_id uuid references public.furniture (id) on delete cascade;

comment on column public.move_item.furniture_id is
	'The piece of furniture this row is about; its name and its choice follow each other (spec 7.19).';

create unique index move_item_furniture_id_key on public.move_item (furniture_id);

-- ---------------------------------------------------------------------------
-- The choice and `coming`
-- ---------------------------------------------------------------------------

create function private.match_furniture_choice()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if tg_op = 'INSERT' then
		if new.choice is not null then
			new.coming := new.choice = 'bring';
		end if;
	elsif new.choice is distinct from old.choice then
		new.coming := coalesce(new.choice, 'bring') = 'bring';
	elsif new.coming is distinct from old.coming then
		-- An app from before the choices.
		if new.coming and new.choice is not null then
			new.choice := 'bring';
		elsif new.choice = 'bring' then
			new.choice := null;
		end if;
	end if;
	return new;
end;
$$;

revoke all on function private.match_furniture_choice() from public;

create trigger furniture_choice_match
	before insert or update on public.furniture
	for each row execute function private.match_furniture_choice();

-- ---------------------------------------------------------------------------
-- From the furniture to the lists
-- ---------------------------------------------------------------------------

-- Puts a piece on the list it belongs to, in the household's latest plan, and
-- takes it off the other. Without a plan there is no list: the plan asks for it.
create function private.list_furniture(p_piece public.furniture)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_plan uuid;
	v_list text := case
		when p_piece.choice = 'buy' then 'buy'
		when p_piece.choice in ('sell', 'give', 'throw') then 'part'
	end;
	v_how text := case when v_list = 'part' then p_piece.choice end;
begin
	if p_piece.choice = 'bring' then
		-- Bought: ticked on the list, and stays there.
		update public.move_item set done_at = now()
			where furniture_id = p_piece.id and list = 'buy' and done_at is null;
	else
		-- What was bought once stays on the list as a thing of its own.
		update public.move_item set furniture_id = null
			where furniture_id = p_piece.id and list = 'buy' and done_at is not null
				and v_list is distinct from 'buy';
	end if;
	delete from public.move_item
		where furniture_id = p_piece.id and list is distinct from v_list and done_at is null;
	-- Kept after all: it was never sold.
	delete from public.move_item
		where furniture_id = p_piece.id and list = 'part' and v_list is distinct from 'part';
	if v_list is null then
		return;
	end if;

	update public.move_item set
			how = v_how,
			done_at = case when list = 'buy' then null else done_at end
		where furniture_id = p_piece.id
			and (how is distinct from v_how or (list = 'buy' and done_at is not null));
	if exists (select 1 from public.move_item where furniture_id = p_piece.id) then
		return;
	end if;
	select p.id into v_plan from public.move_plan p
		where p.household_id = p_piece.household_id
		order by p.created_at desc, p.id limit 1;
	if v_plan is not null then
		insert into public.move_item (id, plan_id, household_id, list, name, how, furniture_id)
			values (gen_random_uuid(), v_plan, p_piece.household_id, v_list, p_piece.name, v_how, p_piece.id);
	end if;
end;
$$;

revoke all on function private.list_furniture(public.furniture) from public;

create function private.follow_furniture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if tg_op = 'UPDATE' and new.name is distinct from old.name then
		update public.move_item set name = new.name where furniture_id = new.id;
	end if;
	if tg_op = 'INSERT' or new.choice is distinct from old.choice then
		perform private.list_furniture(new);
	end if;
	return null;
end;
$$;

revoke all on function private.follow_furniture() from public;

create trigger furniture_follow
	after insert or update on public.furniture
	for each row execute function private.follow_furniture();

-- A removed piece leaves the lists, but what was sold or bought is still true.
create function private.release_furniture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	update public.move_item set furniture_id = null
		where furniture_id = old.id and done_at is not null;
	return old;
end;
$$;

revoke all on function private.release_furniture() from public;

create trigger furniture_release
	before delete on public.furniture
	for each row execute function private.release_furniture();

-- ---------------------------------------------------------------------------
-- From the lists to the furniture
-- ---------------------------------------------------------------------------

create function private.follow_move_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if old.furniture_id is null then
		return null;
	end if;
	if tg_op = 'DELETE' then
		-- Not when the whole plan goes: the choices are the household's.
		if not exists (select 1 from public.move_plan p where p.id = old.plan_id) then
			return null;
		end if;
		-- Tidied away once it is sold, it is still sold: only what was left to do is undecided again.
		if old.list = 'part' then
			if old.done_at is not null then
				return null;
			end if;
			update public.furniture set choice = null
				where id = old.furniture_id and choice in ('sell', 'give', 'throw');
		else
			delete from public.furniture where id = old.furniture_id and choice = 'buy';
		end if;
	elsif new.furniture_id is null then
		return null;
	elsif new.list = 'part' and new.how is distinct from old.how then
		update public.furniture set choice = new.how
			where id = new.furniture_id and choice is distinct from new.how;
	elsif new.list = 'buy' and (new.done_at is null) <> (old.done_at is null) then
		update public.furniture set choice = case when new.done_at is null then 'buy' else 'bring' end
			where id = new.furniture_id
				and choice = case when new.done_at is null then 'bring' else 'buy' end;
	end if;
	return null;
end;
$$;

revoke all on function private.follow_move_item() from public;

create trigger move_item_follow
	after update or delete on public.move_item
	for each row execute function private.follow_move_item();

-- As in 20270101110042_move_lists.sql, plus: a piece of furniture has its own name
-- here too, and always something that becomes of it.
create or replace function private.check_move_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if new.assignee_id is not null and not exists (
		select 1 from public.profile p
		where p.id = new.assignee_id and p.household_id = new.household_id
	) then
		raise exception 'move_member_not_in_household' using errcode = 'P0001';
	end if;
	if tg_op = 'UPDATE' and new.furniture_id is not null then
		if new.name is distinct from old.name then
			new.name := coalesce(
				(select f.name from public.furniture f where f.id = new.furniture_id), new.name
			);
		end if;
		if new.list = 'part' then
			new.how := coalesce(new.how, old.how);
		end if;
	end if;
	if tg_op = 'UPDATE' and new.done_at is distinct from old.done_at then
		if old.done_at is not null and new.done_at is not null then
			new.done_at := old.done_at;
		elsif new.done_at is null then
			new.done_by := null;
		else
			-- A phone's clock can be wrong; no tick is from the future.
			new.done_at := least(new.done_at, now());
			new.done_by := auth.uid();
		end if;
	end if;
	return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Another signed home
-- ---------------------------------------------------------------------------

-- The choices are about the move the household is making: what is left to do
-- follows along to the new plan. After a move that is over, what came along is
-- there to decide about again.
create function private.take_furniture_along()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_piece public.furniture;
begin
	update public.move_item set plan_id = new.id
		where household_id = new.household_id and furniture_id is not null
			and done_at is null and plan_id <> new.id;
	if exists (
		select 1 from public.move_plan p
		where p.household_id = new.household_id and p.id <> new.id
			and p.move_in_on < least(new.move_in_on, (now() at time zone 'Europe/Stockholm')::date)
	) then
		update public.furniture set choice = null
			where household_id = new.household_id and choice = 'bring';
	end if;
	for v_piece in
		select f.* from public.furniture f
		where f.household_id = new.household_id and f.choice in ('sell', 'give', 'throw', 'buy')
			and not exists (select 1 from public.move_item i where i.furniture_id = f.id)
		order by f.created_at, f.name, f.id
	loop
		perform private.list_furniture(v_piece);
	end loop;
	return null;
end;
$$;

revoke all on function private.take_furniture_along() from public;

create trigger move_plan_furniture
	after insert on public.move_plan
	for each row execute function private.take_furniture_along();

-- ---------------------------------------------------------------------------
-- The plan's task
-- ---------------------------------------------------------------------------

alter table public.move_task
	drop constraint move_task_kind_check,
	add constraint move_task_kind_check check (kind in (
		'notice', 'contract', 'sorting', 'movers', 'electricity', 'broadband', 'packing',
		'insurance', 'mail', 'furnishing', 'cleaning', 'photos', 'registration', 'keys', 'boxes',
		'custom'
	));

-- A plan that is already under way gets the task too, unless the packing is done.
-- The date is the usual one (src/lib/move-plan.ts), or today when that has passed.
insert into public.move_task (household_id, plan_id, kind, due_on)
	select p.household_id, p.id, 'sorting',
		greatest(p.move_in_on - 42, (now() at time zone 'Europe/Stockholm')::date)
	from public.move_plan p
	where p.move_in_on > (now() at time zone 'Europe/Stockholm')::date
		and not exists (
			select 1 from public.move_task t
			where t.plan_id = p.id
				and (t.kind = 'sorting' or (t.kind = 'packing' and t.done_at is not null))
		);

-- ---------------------------------------------------------------------------
-- The home in 3D, shared by link
-- ---------------------------------------------------------------------------

-- As in 20270101075548_correct_plan_openings.sql, without what does not come along:
-- the household's own drawing leaves it out too.
create or replace function private.model_payload(p_household_id uuid, p_listing_id uuid, p_plan_url text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'scale', case when s.plan_url is not null then jsonb_build_object(
			'ax', s.ax, 'ay', s.ay, 'bx', s.bx, 'by', s."by", 'length_cm', s.length_cm
		) end,
		-- What was measured in the plan's rooms, and the ceiling, but not who measured.
		-- A room on no plan is left out: the page does not show it.
		'measures', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'room', e.room, 'x', e.x, 'y', e.y,
				'width_cm', e.width_cm, 'length_cm', e.length_cm, 'height_cm', e.height_cm,
				'width_ok', e.width_ok, 'length_ok', e.length_ok
			) order by e.created_at, e.room), '[]')
			from public.plan_measure e
			where e.listing_id = p_listing_id and e.household_id = p_household_id
				and (e.plan_url = p_plan_url or (e.plan_url = '' and e.room = ''))
		),
		-- The rooms as a member corrected them count before the AI's.
		'rooms', private.only_keys(
			coalesce(ro.rooms, r.reading -> 'rooms'), array['name', 'x1', 'y1', 'x2', 'y2']
		),
		-- With the width of each door that the household has measured.
		'doors', (
			select coalesce(jsonb_agg(
				e.door || case when w.width_cm is null then '{}' else jsonb_build_object('width_cm', w.width_cm) end
				order by e.at
			), '[]')
			from jsonb_array_elements(private.only_keys(
				coalesce(co.doors, r.reading -> 'doors'), array['x', 'y']
			))
				with ordinality as e(door, at)
			left join public.plan_door w
				on w.listing_id = p_listing_id and w.plan_url = p_plan_url
				and w.household_id = p_household_id
				and w.x = round((e.door ->> 'x')::numeric, 4) and w.y = round((e.door ->> 'y')::numeric, 4)
		),
		'wardrobes', private.only_keys(
			r.reading -> 'wardrobes', array['name', 'x1', 'y1', 'x2', 'y2']
		),
		'windows', private.only_keys(
			coalesce(co.windows, r.reading -> 'windows'), array['x1', 'y1', 'x2', 'y2']
		),
		-- Everything here is as on the landlord's drawing; the page turns it.
		'mirrored', coalesce(co.mirrored, false),
		'furniture', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'name', f.name, 'width_cm', f.width_cm, 'depth_cm', f.depth_cm,
				'x', p.x, 'y', p.y, 'turn', p.turn
			) || case when f.height_cm is null then '{}' else jsonb_build_object('height_cm', f.height_cm) end
			order by f.created_at, f.name, f.id), '[]')
			from public.furniture_place p
			join public.furniture f on f.id = p.furniture_id and (f.coming or f.choice = 'buy')
			where p.listing_id = p_listing_id and p.plan_url = p_plan_url
				and p.household_id = p_household_id
		),
		-- What the household has corrected, and what AI read, which counts elsewhere.
		'materials', (
			select jsonb_build_object(
				'rooms', private.only_keys(m.materials -> 'rooms', array['x', 'y', 'floor', 'wall']),
				'kitchen', m.materials -> 'kitchen'
			)
			from public.plan_materials m
			where m.listing_id = p_listing_id and m.plan_url = p_plan_url
				and m.household_id = p_household_id
		),
		'materials_read', (
			select jsonb_build_object(
				'rooms', private.only_keys(m.materials -> 'rooms', array['x', 'y', 'floor', 'wall']),
				'kitchen', m.materials -> 'kitchen'
			)
			from public.plan_materials_reading m
			where m.listing_id = p_listing_id and m.plan_url = p_plan_url
				and m.household_id = p_household_id and m.materials is not null
		)
	)
	from public.listing l
	left join public.plan_scale s
		on s.listing_id = l.id and s.plan_url = p_plan_url and s.household_id = l.household_id
	left join public.plan_reading r
		on r.listing_id = l.id and r.plan_url = p_plan_url and r.household_id = l.household_id
	left join public.plan_rooms ro
		on ro.listing_id = l.id and ro.plan_url = p_plan_url and ro.household_id = l.household_id
	left join public.plan_correction co
		on co.listing_id = l.id and co.plan_url = p_plan_url and co.household_id = l.household_id
	where l.id = p_listing_id and l.household_id = p_household_id
		and (s.plan_url is not null or exists (
			select 1 from public.plan_measure e
			where e.listing_id = l.id and e.household_id = l.household_id
				and e.plan_url = p_plan_url and e.room <> ''
		));
$$;
