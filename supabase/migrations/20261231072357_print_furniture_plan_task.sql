-- The moving plan can start with "Print the furniture plan" (issue #349,
-- spec 7.19, 7.21), about a week before the move, for a home whose floor plan
-- has a scale. src/lib/move-plan.ts decides when and names it.
--
-- Safe to apply while the current app runs: only a wider check, and the
-- current app adds no such tasks.

alter table public.move_task
	drop constraint move_task_kind_check,
	add constraint move_task_kind_check check (kind in (
		'notice', 'contract', 'movers', 'electricity', 'broadband', 'insurance', 'mail',
		'furnishing', 'cleaning', 'photos', 'registration', 'keys', 'custom'
	));
