-- The original graduate thesis exceeds 25 MiB. Match the project's existing
-- 50 MiB allowance without changing the private bucket's access policies.
update storage.buckets
set file_size_limit = 52428800
where id = 'research-documents' and public = false;
