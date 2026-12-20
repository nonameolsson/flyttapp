-- The hourly fetch may now run for up to five minutes (Vercel Pro), so the
-- scheduled job waits that long for the app's answer before pg_net gives up.
-- Otherwise a run longer than a minute still finishes, but its answer never
-- reaches net._http_response. Changes only the timeout in the existing job's
-- command (the URL and secret stay in Vault); does nothing where the job or
-- pg_cron is missing (local tests, a project without the job).

do $$
declare
	v_job bigint;
	v_command text;
begin
	if to_regclass('cron.job') is null then
		return;
	end if;
	execute $q$select jobid, command from cron.job where jobname = 'fetch-listings'$q$
		into v_job, v_command;
	if v_job is null or v_command not like '%timeout_milliseconds := 60000%' then
		return;
	end if;
	execute 'select cron.alter_job(job_id := $1, command := $2)'
		using v_job, replace(v_command, 'timeout_milliseconds := 60000', 'timeout_milliseconds := 300000');
end;
$$;
