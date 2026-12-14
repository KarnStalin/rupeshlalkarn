-- Guest requests and email-delivered reading capabilities. No reader account.
begin;
create table public.reading_requests (
 id uuid primary key default gen_random_uuid(),
 document_id text not null references public.document_catalog(id),
 email text not null check(char_length(email) between 5 and 254),
 requester_name text not null check(char_length(requester_name) between 2 and 120),
 affiliation text not null default 'Not provided',
 purpose text not null check(char_length(purpose) between 15 and 1200),
 status text not null default 'pending' check(status in ('pending','approved','denied','revoked')),
 requested_at timestamptz not null default now(),
 decided_at timestamptz, expires_at timestamptz,
 approved_by uuid references auth.users(id),
 owner_notified_at timestamptz, approval_emailed_at timestamptz,
 legacy_request_id uuid unique,
 unique(document_id,email),
 check(status <> 'approved' or expires_at is not null)
);
alter table public.reading_requests enable row level security;
revoke all on public.reading_requests from public,anon,authenticated;
grant select on public.reading_requests to authenticated;
grant all on public.reading_requests to service_role;
create policy reading_requests_owner on public.reading_requests for select to authenticated using(public.is_library_owner());

create table public.reading_grants (
 id uuid primary key default gen_random_uuid(),
 request_id uuid references public.reading_requests(id) on delete cascade,
 document_id text not null references public.document_catalog(id),
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 recipient_email text not null,
 owner_preview_user uuid references auth.users(id) on delete cascade,
 expires_at timestamptz not null,
 revoked_at timestamptz,
 created_at timestamptz not null default now(),
 check((request_id is not null and owner_preview_user is null) or (request_id is null and owner_preview_user is not null))
);
alter table public.reading_grants enable row level security;
revoke all on public.reading_grants from public,anon,authenticated;
grant all on public.reading_grants to service_role;

create table public.reading_mail_outbox (
 id uuid primary key,
 request_id uuid not null references public.reading_requests(id) on delete cascade,
 kind text not null check(kind in ('owner_request','reader_approved')),
 payload_encrypted text,
 status text not null default 'pending' check(status in ('pending','sending','sent','failed','cancelled')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 sent_at timestamptz, last_error text
);
alter table public.reading_mail_outbox enable row level security;
revoke all on public.reading_mail_outbox from public,anon,authenticated;
grant all on public.reading_mail_outbox to service_role;
create index reading_mail_due on public.reading_mail_outbox(status,next_attempt_at);

create table public.reading_request_rates (
 id bigint generated always as identity primary key,
 ip_hash text not null, created_at timestamptz not null default now()
);
alter table public.reading_request_rates enable row level security;
revoke all on public.reading_request_rates from public,anon,authenticated;
grant all on public.reading_request_rates to service_role;
grant usage,select on sequence public.reading_request_rates_id_seq to service_role;
create index reading_rate_time on public.reading_request_rates(created_at);

-- Keep the existing requests and decisions. No historical email is sent here.
insert into public.reading_requests(id,document_id,email,requester_name,affiliation,purpose,status,requested_at,decided_at,expires_at,legacy_request_id)
select distinct on (document_id,lower(email)) id,document_id,lower(email),requester_name,affiliation,purpose,status,requested_at,decided_at,expires_at,id
from public.document_requests order by document_id,lower(email),requested_at desc;

create function public.submit_reading_request(p_document text,p_email text,p_name text,p_affiliation text,p_purpose text,p_ip_hash text,p_job uuid,p_payload text)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.reading_requests; v_id uuid;
begin
 if not exists(select 1 from public.document_catalog where id=p_document and published) then raise exception 'Document unavailable.'; end if;
 if p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(p_email)>254
  or char_length(trim(p_name)) not between 2 and 120 or char_length(trim(p_purpose)) not between 15 and 1200
  or char_length(p_affiliation)>180 or p_ip_hash !~ '^[a-f0-9]{64}$' or char_length(p_payload)>24000 then raise exception 'Invalid request.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('rlk-reading-request-rate',0));
 select * into r from public.reading_requests where document_id=p_document and email=lower(trim(p_email)) for update;
 if found and (r.status='pending' or (r.status='approved' and r.expires_at>now())) then return r.id; end if;
 if found and r.requested_at>now()-interval '1 hour' then raise exception 'Please wait before requesting this document again.'; end if;
 delete from public.reading_request_rates where created_at<now()-interval '7 days';
 if (select count(*) from public.reading_request_rates where ip_hash=p_ip_hash and created_at>now()-interval '1 hour')>=5
  or (select count(*) from public.reading_request_rates where created_at>now()-interval '1 day')>=40 then raise exception 'Request limit reached. Please try later.'; end if;
 insert into public.reading_request_rates(ip_hash) values(p_ip_hash);
 if r.id is not null then
  update public.reading_requests set requester_name=trim(p_name),affiliation=coalesce(nullif(trim(p_affiliation),''),'Not provided'),purpose=trim(p_purpose),status='pending',requested_at=now(),decided_at=null,expires_at=null,owner_notified_at=null,approval_emailed_at=null where id=r.id returning id into v_id;
  update public.reading_grants set revoked_at=now() where request_id=v_id and revoked_at is null;
 else
  insert into public.reading_requests(document_id,email,requester_name,affiliation,purpose)
   values(p_document,lower(trim(p_email)),trim(p_name),coalesce(nullif(trim(p_affiliation),''),'Not provided'),trim(p_purpose)) returning id into v_id;
 end if;
 insert into public.reading_mail_outbox(id,request_id,kind,payload_encrypted) values(p_job,v_id,'owner_request',p_payload);
 return v_id;
end;
$$;
revoke all on function public.submit_reading_request(text,text,text,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.submit_reading_request(text,text,text,text,text,text,uuid,text) to service_role;

create function public.decide_reading_request(p_owner uuid,p_request uuid,p_decision text,p_expiry timestamptz,p_hash text,p_job uuid,p_payload text)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.reading_requests;
begin
 if not exists(select 1 from public.library_owners where user_id=p_owner) then raise exception 'Owner access required.'; end if;
 select * into r from public.reading_requests where id=p_request for update;
 if not found then raise exception 'Request not found.'; end if;
 if p_decision not in ('approved','denied','revoked') then raise exception 'Invalid decision.'; end if;
 if exists(select 1 from public.reading_mail_outbox where id=p_job and request_id=p_request) then return p_job; end if;
 if p_decision='approved' then
  if p_expiry is null or p_expiry<=now()+interval '30 seconds' or p_expiry>now()+interval '90 days' then raise exception 'Choose a future access period within 90 days.'; end if;
  if p_hash !~ '^[a-f0-9]{64}$' or p_payload is null or char_length(p_payload)>24000 then raise exception 'Invalid reading link.'; end if;
  if not exists(select 1 from public.document_files where document_id=r.document_id) then raise exception 'Upload the private PDF before approving.'; end if;
 end if;
 update public.reading_grants set revoked_at=now() where request_id=p_request and revoked_at is null;
 update public.reading_mail_outbox set status='cancelled',payload_encrypted=null,updated_at=now() where request_id=p_request and kind='reader_approved' and status in ('pending','failed','sending');
 update public.reading_requests set status=p_decision,decided_at=now(),approved_by=p_owner,expires_at=case when p_decision='approved' then p_expiry else null end,approval_emailed_at=null where id=p_request;
 if p_decision='approved' then
  insert into public.reading_grants(request_id,document_id,token_hash,recipient_email,expires_at) values(p_request,r.document_id,p_hash,r.email,p_expiry);
  insert into public.reading_mail_outbox(id,request_id,kind,payload_encrypted) values(p_job,p_request,'reader_approved',p_payload);
  return p_job;
 end if;
 return null;
end;
$$;
revoke all on function public.decide_reading_request(uuid,uuid,text,timestamptz,text,uuid,text) from public,anon,authenticated;
grant execute on function public.decide_reading_request(uuid,uuid,text,timestamptz,text,uuid,text) to service_role;

create function public.claim_reading_mail(p_job uuid default null)
returns setof public.reading_mail_outbox language sql security definer set search_path='' as $$
 with due as (
  select id from public.reading_mail_outbox where (p_job is null or id=p_job) and attempts<5
   and (status in ('pending','failed') or (status='sending' and updated_at<now()-interval '3 minutes')) and next_attempt_at<=now()
  order by next_attempt_at limit 10 for update skip locked
 ) update public.reading_mail_outbox m set status='sending',attempts=m.attempts+1,updated_at=now() from due where m.id=due.id returning m.*;
$$;
revoke all on function public.claim_reading_mail(uuid) from public,anon,authenticated;
grant execute on function public.claim_reading_mail(uuid) to service_role;

create function public.finish_reading_mail(p_job uuid,p_sent boolean,p_error text default null)
returns void language plpgsql security definer set search_path='' as $$
declare j public.reading_mail_outbox;
begin
 select * into j from public.reading_mail_outbox where id=p_job for update;
 if not found or j.status<>'sending' then return; end if;
 if p_sent then
  update public.reading_mail_outbox set status='sent',sent_at=now(),updated_at=now(),payload_encrypted=null,last_error=null where id=p_job;
  if j.kind='owner_request' then update public.reading_requests set owner_notified_at=now() where id=j.request_id;
  else update public.reading_requests set approval_emailed_at=now() where id=j.request_id; end if;
 else
  update public.reading_mail_outbox set status='failed',updated_at=now(),last_error=left(p_error,180),next_attempt_at=now()+make_interval(mins=>power(2,least(attempts,5))::integer) where id=p_job;
 end if;
end;
$$;
revoke all on function public.finish_reading_mail(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.finish_reading_mail(uuid,boolean,text) to service_role;
-- Retain legacy records for history, but retire the previous reader/account RPCs.
revoke execute on function public.request_document_access(text,text,text,text) from authenticated;
revoke execute on function public.review_document_request(uuid,text,timestamptz) from authenticated;
commit;
