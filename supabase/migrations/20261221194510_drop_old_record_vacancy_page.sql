-- Drops the three-argument record_vacancy_page() (issue #173).
--
-- 20261221193412_vacancy_page_change_text.sql (issue #160) added
-- record_vacancy_page(text, text, integer, text), which also keeps the
-- page's text, and left the three-argument version for the app that ran
-- while it was deployed. No app calls it any more.
--
-- Safe to apply only once a release with #160 runs in production: an
-- older app would still call the dropped function, and its vacancy page
-- reads would fail (logged; listings are still saved).

drop function public.record_vacancy_page(text, text, integer);
