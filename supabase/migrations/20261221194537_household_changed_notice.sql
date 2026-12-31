-- A notification for the other member when a replay of the setup steps
-- (spec 7.1, Settings > Account > "Visa introduktionen igen") renames the
-- household or changes its town. The app writes it with the service role,
-- as it does member_left; this only adds the kind to the check.
--
-- Safe to apply while the current app runs: the check only widens.

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed'
		)
	);
