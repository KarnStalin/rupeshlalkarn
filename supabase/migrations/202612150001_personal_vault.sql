-- Owner-only encrypted personal records. No journal plaintext belongs in this schema.
begin;
create table if not exists public.personal_vaults (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 id uuid not null unique,
 version integer not null default 1 check (version = 1),
 salt text not null check (salt ~ '^[A-Za-z0-9+/]{22}==$'),
 iterations integer not null check (iterations between 600000 and 2000000),
 wrapped_key jsonb not null check (
   jsonb_typeof(wrapped_key) = 'object' and wrapped_key ?& array['v','iv','ciphertext'] and jsonb_typeof(wrapped_key->'v')='number' and jsonb_typeof(wrapped_key->'iv')='string' and jsonb_typeof(wrapped_key->'ciphertext')='string' and wrapped_key->>'v' = '1'
   and wrapped_key->>'iv' ~ '^[A-Za-z0-9+/]{16}$'
   and length(wrapped_key->>'ciphertext') between 64 and 200),
 created_at timestamptz not null default now(),
 unique(owner_id,id)
);
alter table public.personal_vaults enable row level security;
revoke all on public.personal_vaults from public, anon, authenticated;
grant select,insert on public.personal_vaults to authenticated;
drop policy if exists personal_vault_owner_read on public.personal_vaults;
create policy personal_vault_owner_read on public.personal_vaults for select to authenticated
 using(owner_id = auth.uid() and public.is_library_owner());
drop policy if exists personal_vault_owner_create on public.personal_vaults;
create policy personal_vault_owner_create on public.personal_vaults for insert to authenticated
 with check(owner_id = auth.uid() and public.is_library_owner());
-- No client update/delete of the key wrapper: accidental reinitialization cannot destroy a journal.
create table if not exists public.personal_entries (
 id uuid primary key,
 owner_id uuid not null,
 vault_id uuid not null,
 version integer not null default 1 check (version = 1),
 payload jsonb not null check (
   jsonb_typeof(payload) = 'object' and payload ?& array['v','iv','ciphertext'] and jsonb_typeof(payload->'v')='number' and jsonb_typeof(payload->'iv')='string' and jsonb_typeof(payload->'ciphertext')='string' and payload->>'v' = '1'
   and payload->>'iv' ~ '^[A-Za-z0-9+/]{16}$'
   and length(payload->>'ciphertext') between 24 and 250000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(owner_id,vault_id) references public.personal_vaults(owner_id,id) on delete cascade
);
create index if not exists personal_entries_owner_created on public.personal_entries(owner_id,created_at,id);
alter table public.personal_entries enable row level security;
revoke all on public.personal_entries from public, anon, authenticated;
grant select,insert,delete on public.personal_entries to authenticated;
grant update(payload) on public.personal_entries to authenticated;
drop policy if exists personal_entries_owner_only on public.personal_entries;
create policy personal_entries_owner_only on public.personal_entries for all to authenticated
 using(owner_id = auth.uid() and public.is_library_owner())
 with check(owner_id = auth.uid() and public.is_library_owner());
-- A durable owner-only queue retries encrypted file deletion after network failures.
create table if not exists public.personal_file_deletions (
 owner_id uuid not null references auth.users(id) on delete cascade,
 entry_id uuid not null,
 created_at timestamptz not null default now(),
 not_before timestamptz not null default (now()+interval '1 hour'),
 primary key(owner_id,entry_id)
);
alter table public.personal_file_deletions enable row level security;
revoke all on public.personal_file_deletions from public,anon,authenticated;
grant select,insert,delete on public.personal_file_deletions to authenticated;
drop policy if exists personal_cleanup_owner_create on public.personal_file_deletions;
create policy personal_cleanup_owner_create on public.personal_file_deletions for insert to authenticated
 with check(owner_id=auth.uid() and public.is_library_owner());
drop policy if exists personal_cleanup_owner_read on public.personal_file_deletions;
create policy personal_cleanup_owner_read on public.personal_file_deletions for select to authenticated
 using(owner_id=auth.uid() and public.is_library_owner());
drop policy if exists personal_cleanup_owner_delete on public.personal_file_deletions;
create policy personal_cleanup_owner_delete on public.personal_file_deletions for delete to authenticated
 using(owner_id=auth.uid() and public.is_library_owner());
create or replace function public.queue_personal_file_deletion() returns trigger
 language plpgsql security definer set search_path='' as $$begin
 -- Auth account deletion also cascades entries; do not recreate a child of the deleted account.
 if not exists(select 1 from auth.users where id=old.owner_id)then return old;end if;
 insert into public.personal_file_deletions(owner_id,entry_id,not_before) values(old.owner_id,old.id,clock_timestamp())
 on conflict(owner_id,entry_id) do update set created_at=clock_timestamp(),not_before=clock_timestamp();
 return old;end;$$;
revoke all on function public.queue_personal_file_deletion() from public,anon,authenticated;
drop trigger if exists personal_file_deletion on public.personal_entries;
create trigger personal_file_deletion after delete on public.personal_entries for each row execute function public.queue_personal_file_deletion();
create or replace function public.touch_personal_entry() returns trigger
 language plpgsql set search_path = '' as $$begin
 new.updated_at = clock_timestamp(); return new;
 end;$$;
revoke all on function public.touch_personal_entry() from public,anon,authenticated;
drop trigger if exists personal_entry_updated on public.personal_entries;
create trigger personal_entry_updated before update on public.personal_entries for each row execute function public.touch_personal_entry();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('personal-vault','personal-vault',false,20971600,array['application/octet-stream'])
 on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists personal_photos_owner_read on storage.objects;
create policy personal_photos_owner_read on storage.objects for select to authenticated
 using(bucket_id='personal-vault' and (storage.foldername(name))[1]=auth.uid()::text and public.is_library_owner());
drop policy if exists personal_photos_owner_create on storage.objects;
create policy personal_photos_owner_create on storage.objects for insert to authenticated
 with check(bucket_id='personal-vault' and (storage.foldername(name))[1]=auth.uid()::text
 and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.bin$' and public.is_library_owner());
drop policy if exists personal_photos_owner_delete on storage.objects;
create policy personal_photos_owner_delete on storage.objects for delete to authenticated
 using(bucket_id='personal-vault' and (storage.foldername(name))[1]=auth.uid()::text and public.is_library_owner());
-- No public bucket, signed URL, or reader policy. Only ciphertext is uploaded.
commit;

notify pgrst, 'reload schema';
