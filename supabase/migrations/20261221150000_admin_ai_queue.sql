-- The AI page's queue and latest summaries for admins (spec 9, issue #55
-- follow-up): which live listings wait for a summary, in the order the
-- hourly run takes them, and which summaries were made last. Titles, areas
-- and times only; never which households have a listing. Admins only.

create function public.admin_ai_queue(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
	perform private.require_admin();
	return jsonb_build_object(
		-- The same listings and order as public.pending_listing_summaries().
		'queue', coalesce((
			select jsonb_agg(q order by q.first_seen_at desc, q.id)
			from (
				select l.id, l.title, l.area, l.first_seen_at,
					(s.listing_id is not null) as changed
				from public.listing l
				left join public.listing_summary s on s.listing_id = l.id
				where l.removed_at is null
					and coalesce(l.description, '') <> ''
					and (s.listing_id is null
						or s.text_hash <> public.listing_text_hash(l.title, l.description))
				order by l.first_seen_at desc, l.id
				limit v_limit
			) q
		), '[]'::jsonb),
		'recent', coalesce((
			select jsonb_agg(r order by r.created_at desc, r.id)
			from (
				select l.id, l.title, l.area, s.created_at, s.model,
					jsonb_array_length(s.red_flags) as flags
				from public.listing_summary s
				join public.listing l on l.id = s.listing_id
				order by s.created_at desc, l.id
				limit v_limit
			) r
		), '[]'::jsonb)
	);
end;
$$;

revoke all on function public.admin_ai_queue(integer) from public, anon;
grant execute on function public.admin_ai_queue(integer) to authenticated;
