-- HKM and Stångåstaden have adapters but were only in a catalog when an
-- admin added them by hand: production lacked Stångåstaden and staging
-- lacked both, so every run refused their listings as unknown_source.
-- This makes sure every database has them. Adds rows only, so the running
-- app is fine with it.
insert into public.landlord (id, name, municipality, website)
values
	('hkm', 'HKM', 'Simrishamn', 'https://hkm.nu'),
	('stangastaden', 'Stångåstaden', 'Linköping', 'https://www.stangastaden.se')
on conflict (id) do nothing;
