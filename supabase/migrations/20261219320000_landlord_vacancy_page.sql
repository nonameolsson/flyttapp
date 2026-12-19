-- A vacancy page per landlord (spec 5, 7.10).
--
-- Small landlords often publish their vacancies as a few paragraphs of text
-- ("2 rum och kök på Påhittegatan 4, 54 kvm, 10 300 kr, ledig 1 februari").
-- Writing an adapter for each of them would be fragile. Instead an admin can
-- store the address of such a page on the landlord; the hourly fetch then
-- reads that page and turns each paragraph that looks like a home into a
-- listing, with the landlord's id as the source (already accepted by
-- ingest_listings() since 20261219280000_landlord_sources.sql).
--
-- Safe to apply while the current app runs: one new nullable column, and
-- admin_save_landlord() gets an extra parameter with a default, so the old
-- call keeps working.

alter table public.landlord
	add column vacancy_url text
		check (vacancy_url ~ '^https?://[^\s]+$' and char_length(vacancy_url) <= 300);

comment on column public.landlord.vacancy_url is
	'The landlord''s vacancy page, read hourly as text when the landlord has no adapter of its own.';

drop function public.admin_save_landlord(text, text, text, text, boolean);

-- Adds a landlord, or changes the name, municipality, website and vacancy
-- page of one. The id never changes once areas use it.
create function public.admin_save_landlord(
	p_id text,
	p_name text,
	p_municipality text,
	p_website text,
	p_new boolean,
	p_vacancy_url text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	if p_new then
		if exists (select 1 from public.landlord where id = p_id) then
			raise exception 'landlord_exists' using errcode = 'P0001';
		end if;
		insert into public.landlord (id, name, municipality, website, vacancy_url)
		values (
			p_id, btrim(coalesce(p_name, '')), btrim(coalesce(p_municipality, '')),
			nullif(btrim(coalesce(p_website, '')), ''),
			nullif(btrim(coalesce(p_vacancy_url, '')), '')
		);
	else
		update public.landlord
		set name = btrim(coalesce(p_name, '')),
			municipality = btrim(coalesce(p_municipality, '')),
			website = nullif(btrim(coalesce(p_website, '')), ''),
			vacancy_url = nullif(btrim(coalesce(p_vacancy_url, '')), '')
		where id = p_id;
		if not found then
			raise exception 'not_found' using errcode = 'P0002';
		end if;
	end if;
end;
$$;

revoke all on function public.admin_save_landlord(text, text, text, text, boolean, text)
	from public, anon;
grant execute on function public.admin_save_landlord(text, text, text, text, boolean, text)
	to authenticated;
