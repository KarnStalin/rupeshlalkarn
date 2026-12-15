"""Real PostgreSQL owner isolation checks in a disposable test database, never production."""
import os,subprocess,uuid
from pathlib import Path
container=os.environ['TEST_POSTGRES_CONTAINER'];database='personal_test_'+uuid.uuid4().hex[:10]
base=['docker','--host=unix:///var/run/docker.sock','exec','-i',container]
def command(args,source=None,ok=True):
 r=subprocess.run(base+args,input=source,text=True,capture_output=True)
 if ok and r.returncode:raise AssertionError(r.stderr)
 return r

def sql(source,role=None,uid='',ok=True):
 prefix=f"set role {role};set request.jwt.claim.sub='{uid}';" if role else ''
 return command(['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],prefix+source,ok)

def allowed(query,value,role='authenticated',uid=None):assert sql(query,role,uid or owner).stdout.strip()==str(value),query

def denied(query,role='authenticated',uid=None):assert sql(query,role,uid or owner,False).returncode!=0,query
owner='11111111-1111-4111-8111-111111111111';other='22222222-2222-4222-8222-222222222222';second_owner='33333333-3333-4333-8333-333333333333'
vault='44444444-4444-4444-8444-444444444444';entry='55555555-5555-4555-8555-555555555555'
wrapped='{"v":1,"iv":"'+'A'*16+'","ciphertext":"'+'A'*64+'"}'
payload='{"v":1,"iv":"'+'A'*16+'","ciphertext":"'+'B'*64+'"}'
try:
 command(['createdb','-U','postgres',database])
 sql('''do $$begin
 if not exists(select 1 from pg_roles where rolname='anon')then create role anon;end if;
 if not exists(select 1 from pg_roles where rolname='authenticated')then create role authenticated;end if;
 end$$;
 create schema auth;create schema storage;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema public,auth,storage to anon,authenticated;
 create table public.library_owners(user_id uuid primary key);
 create function public.is_library_owner()returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.library_owners where user_id=auth.uid())$$;
 revoke all on public.library_owners from public,anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
 create function storage.foldername(text)returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
 alter table storage.objects enable row level security;grant all on storage.objects to anon,authenticated;
 ''')
 migration=(Path(__file__).resolve().parents[1]/'supabase/migrations/202612150001_personal_vault.sql').read_text()
 sql(migration);sql(migration)
 sql(f"insert into auth.users values('{owner}'),('{other}'),('{second_owner}');insert into public.library_owners values('{owner}'),('{second_owner}');")
 create=lambda uid:f"insert into public.personal_vaults(owner_id,id,salt,iterations,wrapped_key)values('{uid}','{vault}','{'A'*22}==',600000,'{wrapped}');"
 denied('select * from public.personal_vaults;','anon');denied('select * from public.personal_entries;','anon');denied('select * from public.personal_file_deletions;','anon')
 denied(create(other),uid=other);sql(create(owner),'authenticated',owner)
 allowed('select count(*) from public.personal_vaults;',1);allowed('select count(*) from public.personal_vaults;',0,uid=other);allowed('select count(*) from public.personal_vaults;',0,uid=second_owner)
 denied("update public.personal_vaults set iterations=600001;");denied('delete from public.personal_vaults;')
 insert=f"insert into public.personal_entries(id,owner_id,vault_id,payload)values('{entry}','{owner}','{vault}','{payload}');"
 denied(insert,uid=other);denied(insert,uid=second_owner);sql(insert,'authenticated',owner)
 allowed('select count(*) from public.personal_entries;',1);allowed('select count(*) from public.personal_entries;',0,uid=other);allowed('select count(*) from public.personal_entries;',0,uid=second_owner)
 denied(f"update public.personal_entries set owner_id='{other}';")
 denied("update public.personal_entries set id=gen_random_uuid();")
 denied("update public.personal_entries set payload='{}';")
 denied("update public.personal_entries set payload='null';")
 sql(f"update public.personal_entries set payload='{payload}';",'authenticated',owner)
 allowed("select count(*) from public.personal_entries where updated_at>created_at;",1)
 allowed("with changed as(update public.personal_entries set payload='"+payload+"' returning id)select count(*)from changed;",0,uid=other)
 allowed("select public::text from storage.buckets where id='personal-vault';",'false',role=None)
 obj=f"insert into storage.objects(bucket_id,name)values('personal-vault','{owner}/{entry}.bin');"
 denied(obj,'anon');denied(obj,uid=other);denied(obj,uid=second_owner)
 denied(f"insert into storage.objects(bucket_id,name)values('personal-vault','{owner}/wrong.jpg');")
 sql(obj,'authenticated',owner)
 allowed('select count(*)from storage.objects;',1);allowed('select count(*)from storage.objects;',0,uid=other);allowed('select count(*)from storage.objects;',0,uid=second_owner);allowed('select count(*)from storage.objects;',0,'anon')
 sql(f"delete from public.personal_entries where id='{entry}';",'authenticated',owner)
 allowed('select count(*)from public.personal_file_deletions;',1)
 allowed('select count(*)from public.personal_file_deletions;',0,uid=other)
 allowed('select count(*)from public.personal_file_deletions;',0,uid=second_owner)
 allowed('select count(*)from public.personal_file_deletions where not_before<=now();',1)
 denied(f"insert into public.personal_file_deletions(owner_id,entry_id)values('{owner}',gen_random_uuid());",uid=other)
 allowed("with deleted as(delete from storage.objects returning id)select count(*)from deleted;",0,uid=other)
 sql('delete from storage.objects;delete from public.personal_file_deletions;','authenticated',owner)
 allowed('select count(*)from storage.objects;',0);allowed('select count(*)from public.personal_file_deletions;',0)
 sql(insert,'authenticated',owner)
 sql(f"delete from auth.users where id='{owner}';")
 allowed('select count(*)from public.personal_entries;',0,role=None)
 allowed('select count(*)from public.personal_vaults;',0,role=None)
 print('PASS real PostgreSQL: anonymous, unrelated users and other owners cannot access the journal; wrapper is immutable; encrypted entries and photos are owner-isolated; deletion cleanup is durable; migration is repeatable.')
finally:command(['dropdb','--if-exists','-U','postgres',database],ok=False)
