-- Application message templates (spec 7.6).
--
-- A household saves its own templates, such as a short introduction of the
-- household, and uses them to pre-fill the message it sends a landlord about
-- a listing. Each template has a Swedish and an English version (either may
-- be left empty); the app picks the version for the language chosen on the
-- listing and fills in placeholders such as {address} and {summary_link}.
-- Messages are copied or opened in the member's own email app; the app never
-- sends them. Both members can add, change and delete the templates.
--
-- Like the finance profile, a template refuses anything shaped like a
-- personal identity number (spec 10).

create table public.message_template (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	name text not null check (char_length(btrim(name)) between 1 and 60),
	body_sv text check (char_length(body_sv) <= 3000),
	body_en text check (char_length(body_en) <= 3000),
	created_by uuid default auth.uid() references auth.users (id) on delete set null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),

	check (nullif(btrim(body_sv), '') is not null or nullif(btrim(body_en), '') is not null),
	check (not private.has_personnummer(concat_ws(' ', name, body_sv, body_en)))
);

comment on table public.message_template is
	'A household''s own text for application messages to landlords, in Swedish and English (spec 7.6).';

create index message_template_household_id_idx on public.message_template (household_id, created_at);

-- Records when a template last changed.
create function private.touch_message_template()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	new.updated_at := now();
	return new;
end;
$$;

revoke all on function private.touch_message_template() from public;

create trigger message_template_touch
	before update on public.message_template
	for each row execute function private.touch_message_template();

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.message_template enable row level security;

revoke all on public.message_template from anon, authenticated;

grant select, delete on public.message_template to authenticated;
grant insert (name, body_sv, body_en) on public.message_template to authenticated;
grant update (name, body_sv, body_en) on public.message_template to authenticated;

create policy "Members can read their household's templates"
	on public.message_template for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add templates to their household"
	on public.message_template for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and created_by = (select auth.uid())
	);

create policy "Members can change their household's templates"
	on public.message_template for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can delete their household's templates"
	on public.message_template for delete to authenticated
	using (household_id = (select private.current_household_id()));
