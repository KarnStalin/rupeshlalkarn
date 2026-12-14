-- Retries notification delivery without exposing the worker credential.
-- The deployment stores rlk_library_mail_worker_token in Vault separately.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.unschedule(jobid) from cron.job where jobname='rlk-library-mail';
select cron.schedule('rlk-library-mail','*/2 * * * *',$job$
 select net.http_post(
  url := 'https://zfsksanbgtsqwghutkcy.supabase.co/functions/v1/library-workflow',
  headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='rlk_library_mail_worker_token')),
  body := '{"action":"deliver-mail"}'::jsonb,
  timeout_milliseconds := 20000
 );
$job$);
commit;
