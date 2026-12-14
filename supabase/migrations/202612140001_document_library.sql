-- Run in the Supabase SQL editor. Contains no credentials or document content.
begin;

create table public.library_owners (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.library_owners enable row level security;
revoke all on public.library_owners from public, anon, authenticated;

create function public.is_library_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.library_owners where user_id = auth.uid());
$$;
revoke all on function public.is_library_owner() from public;
grant execute on function public.is_library_owner() to anon, authenticated;

create table public.document_catalog (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  title text not null check (char_length(title) between 3 and 300),
  category text not null check (category in ('Master’s thesis', 'Undergraduate project', 'Research report', 'Other document')),
  year integer not null check (year between 1900 and 2200),
  description text not null check (char_length(description) between 10 and 1200),
  published boolean not null default true
);
alter table public.document_catalog enable row level security;
revoke all on public.document_catalog from public, anon, authenticated;
grant select on public.document_catalog to anon, authenticated;
grant insert, update, delete on public.document_catalog to authenticated;
create policy catalog_read on public.document_catalog for select to anon, authenticated
  using (published or public.is_library_owner());
create policy catalog_manage on public.document_catalog for all to authenticated
  using (public.is_library_owner()) with check (public.is_library_owner());

-- Storage paths and original file names are never in the public catalog.
create table public.document_files (
  document_id text primary key references public.document_catalog(id) on delete cascade,
  storage_path text not null unique check (storage_path ~ '^[a-z0-9-]+/[a-zA-Z0-9-]+\.pdf$'),
  original_name text not null check (char_length(original_name) between 1 and 255),
  updated_at timestamptz not null default now()
);
alter table public.document_files enable row level security;
revoke all on public.document_files from public, anon, authenticated;
grant select, insert, update, delete on public.document_files to authenticated;
create policy files_owner_only on public.document_files for all to authenticated
  using (public.is_library_owner()) with check (public.is_library_owner());

create table public.document_requests (
  id uuid primary key default gen_random_uuid(),
  document_id text not null references public.document_catalog(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  requester_name text not null check (char_length(requester_name) between 2 and 120),
  affiliation text not null check (char_length(affiliation) between 2 and 180),
  purpose text not null check (char_length(purpose) between 15 and 1200),
  status text not null default 'pending' check (status in ('pending','approved','denied','revoked')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  expires_at timestamptz,
  unique (document_id, user_id),
  check (status <> 'approved' or expires_at is not null)
);
alter table public.document_requests enable row level security;
revoke all on public.document_requests from public, anon, authenticated;
grant select on public.document_requests to authenticated;
create policy requests_read on public.document_requests for select to authenticated
  using (user_id = auth.uid() or public.is_library_owner());
grant select on public.library_owners, public.document_catalog, public.document_files, public.document_requests to service_role;
-- No client INSERT/UPDATE/DELETE policy: requests and decisions use the RPCs below.

create function public.request_document_access(p_document_id text, p_name text, p_affiliation text, p_purpose text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_request public.document_requests;
  v_id uuid;
begin
  select email into v_email from auth.users where id = v_user and email_confirmed_at is not null;
  if v_email is null then raise exception 'Verify your email before requesting access.'; end if;
  if not exists(select 1 from public.document_catalog where id = p_document_id and published) then
    raise exception 'This document is not available for requests.';
  end if;
  if char_length(trim(p_name)) not between 2 and 120
    or char_length(trim(p_affiliation)) not between 2 and 180
    or char_length(trim(p_purpose)) not between 15 and 1200 then
    raise exception 'Complete your name, affiliation and purpose.';
  end if;
  -- Serialize submissions for the same reader/document, including the first one.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_document_id, 0));
  select * into v_request from public.document_requests
    where user_id = v_user and document_id = p_document_id for update;
  if found then
    if v_request.status = 'pending' or (v_request.status = 'approved' and v_request.expires_at > now()) then
      return v_request.id;
    end if;
    if v_request.requested_at > now() - interval '10 minutes' then
      raise exception 'Please wait before submitting another request for this document.';
    end if;
    update public.document_requests set requester_name = trim(p_name), affiliation = trim(p_affiliation),
      purpose = trim(p_purpose), email = v_email, status = 'pending', requested_at = now(),
      decided_at = null, expires_at = null where id = v_request.id returning id into v_id;
  else
    insert into public.document_requests(document_id,user_id,email,requester_name,affiliation,purpose)
      values(p_document_id,v_user,v_email,trim(p_name),trim(p_affiliation),trim(p_purpose)) returning id into v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.request_document_access(text,text,text,text) from public;
grant execute on function public.request_document_access(text,text,text,text) to authenticated;

create function public.review_document_request(p_request_id uuid, p_decision text, p_expires_at timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_doc text;
begin
  if not public.is_library_owner() then raise exception 'Owner access required.'; end if;
  if p_decision not in ('approved','denied','revoked') then raise exception 'Invalid decision.'; end if;
  select document_id into v_doc from public.document_requests where id = p_request_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if p_decision = 'approved' then
    if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '90 days' then
      raise exception 'Choose an expiry within the next 90 days.';
    end if;
    if not exists(select 1 from public.document_files where document_id = v_doc) then
      raise exception 'Upload the private PDF before approving access.';
    end if;
  end if;
  update public.document_requests set status = p_decision, decided_at = now(),
    expires_at = case when p_decision = 'approved' then p_expires_at else null end
    where id = p_request_id;
end;
$$;
revoke all on function public.review_document_request(uuid,text,timestamptz) from public;
grant execute on function public.review_document_request(uuid,text,timestamptz) to authenticated;

insert into public.document_catalog(id,title,category,year,description) values
 ('masters-thesis','Physics-Guided Descriptor Modeling of MXene for Thermal, Photothermal, and Electrochemical Applications','Master’s thesis',2026,
  'Graduate research connecting MXene preparation and materials characterization with thermal, photothermal and electrochemical evaluation and physics-guided modelling.'),
 ('undergraduate-report','Testing of Performance and Emission Improvement of Plastic Pyrolysis Oil and Jatropha Blend in IC Engines','Undergraduate project',2019,
  'An experimental undergraduate project on fuel-blend preparation, engine performance testing and exhaust-emission measurements.');

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('research-documents','research-documents',false,26214400,array['application/pdf'])
 on conflict(id) do update set public = false, file_size_limit = excluded.file_size_limit,
   allowed_mime_types = excluded.allowed_mime_types;
create policy research_files_owner_select on storage.objects for select to authenticated
 using(bucket_id = 'research-documents' and public.is_library_owner());
create policy research_files_owner_insert on storage.objects for insert to authenticated
 with check(bucket_id = 'research-documents' and public.is_library_owner());
create policy research_files_owner_update on storage.objects for update to authenticated
 using(bucket_id = 'research-documents' and public.is_library_owner())
 with check(bucket_id = 'research-documents' and public.is_library_owner());
create policy research_files_owner_delete on storage.objects for delete to authenticated
 using(bucket_id = 'research-documents' and public.is_library_owner());

-- Readers never receive a Storage SELECT policy. Only the server-side function
-- issues short-lived links after checking email, approval and expiry.
commit;
