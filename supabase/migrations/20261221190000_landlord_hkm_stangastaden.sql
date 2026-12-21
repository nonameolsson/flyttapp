-- HKM (Simrishamn) and Stångåstaden (Linköping) have adapters, and production
-- has them in its catalog (added on the admin page). A database without the
-- rows, such as staging, fails every run of their adapters with
-- `unknown_source`; this makes sure every database has them. A row with the
-- same id or name is left as it is.
insert into public.landlord (id, name, municipality, website)
select s.id, s.name, s.municipality, s.website
from (
	values
		('hkm', 'HKM', 'Simrishamn', 'https://hkm.nu'),
		('stangastaden', 'Stångåstaden', 'Linköping', 'https://www.stangastaden.se')
) as s (id, name, municipality, website)
where not exists (
	select 1 from public.landlord l where l.id = s.id or lower(l.name) = lower(s.name)
);
