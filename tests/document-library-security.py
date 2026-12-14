#!/usr/bin/env python3
"""Real PostgreSQL RLS tests against an isolated Docker test database.
Run: TEST_POSTGRES_CONTAINER=your_disposable_postgres python tests/document-library-security.py
The container must have a local postgres superuser. Never target a production DB.
"""
import os,subprocess,uuid
from pathlib import Path
container=os.environ['TEST_POSTGRES_CONTAINER'];db='rlk_test_'+uuid.uuid4().hex[:12]
def command(args,source=None,ok=True):
 r=subprocess.run(['docker','exec','-i',container]+args,input=source,text=True,capture_output=True)
 if ok and r.returncode:raise AssertionError(r.stderr)
 return r
def sql(source,role=None,uid=None,ok=True):
 pre=(f"set role {role};set request.jwt.claim.sub='{uid or ''}';" if role else '')
 return command(['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],pre+source,ok)
def allowed(source,expected,role='authenticated',uid=None):
 assert sql(source,role,uid).stdout.strip()==str(expected),source

def denied(source,role='authenticated',uid=None):
 assert sql(source,role,uid,ok=False).returncode!=0,source
owner='11111111-1111-4111-8111-111111111111';alice='22222222-2222-4222-8222-222222222222';bob='33333333-3333-4333-8333-333333333333';unverified='44444444-4444-4444-8444-444444444444'
try:
 command(['createdb','-U','postgres',db])
 sql("""
 do $$begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
 end$$;
 create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth,storage,public to anon,authenticated,service_role;
 grant execute on function auth.uid() to anon,authenticated,service_role;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant all on storage.objects to anon,authenticated,service_role;
 """)
 for migration in sorted((Path(__file__).resolve().parents[1]/'supabase/migrations').glob('20261214*_document_*.sql')):
  sql(migration.read_text())
 sql(f"""insert into auth.users values('{owner}','owner@example.test',now()),('{alice}','alice@example.test',now()),('{bob}','bob@example.test',now()),('{unverified}','unverified@example.test',null);
 insert into public.library_owners values('{owner}');
 insert into public.document_files values('masters-thesis','masters-thesis/12345678.pdf','private-thesis.pdf',now());""")
 allowed('select count(*) from public.document_catalog;',2,'anon')
 denied('select * from public.document_requests;','anon');denied('select * from public.library_owners;','anon')
 allowed('select count(*) from public.document_files;',0,uid=alice)
 allowed('select count(*) from storage.objects;',0,'anon')
 denied("insert into storage.objects(bucket_id,name) values('research-documents','stolen.pdf');",uid=alice)
 denied("select public.request_document_access('masters-thesis','Anon','University','Academic reading purpose.');",'anon')
 denied("select public.request_document_access('masters-thesis','Unverified','University','Academic reading purpose.');",uid=unverified)
 request=lambda doc,name:f"select public.request_document_access('{doc}','{name}','Test University','Independent academic reading and discussion.');"
 aid=sql(request('masters-thesis','Alice'),'authenticated',alice).stdout.strip()
 assert sql(request('masters-thesis','Alice'),'authenticated',alice).stdout.strip()==aid
 allowed('select count(*) from public.document_requests;',1,uid=alice)
 allowed('select count(*) from public.document_requests;',0,uid=bob)
 allowed('select email from public.document_requests;', 'alice@example.test',uid=alice)
 denied(f"update public.document_requests set status='approved',expires_at=now()+interval '1 year' where id='{aid}';",uid=alice)
 denied(f"select public.review_document_request('{aid}','approved',now()+interval '1 hour');",uid=alice)
 denied("insert into public.library_owners values('22222222-2222-4222-8222-222222222222');",uid=alice)
 denied("insert into public.document_files values('undergraduate-report','undergraduate-report/x.pdf','x.pdf',now());",uid=alice)
 bid=sql(request('undergraduate-report','Bob'),'authenticated',bob).stdout.strip()
 denied(f"select public.review_document_request('{bid}','approved',now()+interval '1 hour');",uid=owner)
 denied(f"select public.review_document_request('{aid}','approved',now()-interval '1 hour');",uid=owner)
 denied(f"select public.review_document_request('{aid}','approved',now()+interval '91 days');",uid=owner)
 sql(f"select public.review_document_request('{aid}','approved',now()+interval '1 hour');",'authenticated',owner)
 allowed('select status from public.document_requests;','approved',uid=alice)
 sql(request('masters-thesis','Alice'),'authenticated',alice)
 allowed('select status from public.document_requests;','approved',uid=alice)
 allowed('select count(*) from public.document_requests;',2,uid=owner)
 allowed('select count(*) from public.document_files;',1,uid=owner)
 sql("insert into storage.objects(bucket_id,name) values('research-documents','masters-thesis/12345678.pdf');",'authenticated',owner)
 allowed('select count(*) from storage.objects;',0,uid=alice)
 allowed('select count(*) from storage.objects;',1,uid=owner)
 sql(f"select public.review_document_request('{aid}','revoked',null);",'authenticated',owner)
 allowed('select status from public.document_requests;','revoked',uid=alice)
 denied(request('masters-thesis','Alice'),uid=alice)
 allowed("select public from storage.buckets where id='research-documents';",'f',role=None)
 allowed("select file_size_limit from storage.buckets where id='research-documents';",52428800,role=None)
 allowed("select count(*) from public.document_requests;",2,role='service_role')
 sql((Path(__file__).resolve().parents[1]/'supabase/migrations/202612140003_guest_reading.sql').read_text())
 allowed('select count(*) from public.reading_requests;',2,uid=owner)
 allowed('select count(*) from public.reading_requests;',0,uid=alice)
 denied('select * from public.reading_requests;','anon')
 for table in ['reading_grants','reading_mail_outbox','reading_request_rates']:
  denied(f'select * from public.{table};',uid=owner)
 denied("insert into public.reading_requests(document_id,email,requester_name,purpose) values('masters-thesis','x@example.test','Guest','Academic reading purpose.');",'anon')
 guest=lambda email,ip='a'*64:f"select public.submit_reading_request('masters-thesis','{email}','Guest Reader','','Independent academic reading.','{ip}','{uuid.uuid4()}','encrypted-test-payload');"
 denied(guest('guest@example.test'),'anon');denied(guest('guest@example.test'),uid=owner)
 gid=sql(guest('guest@example.test'),'service_role').stdout.strip()
 assert sql(guest('guest@example.test'),'service_role').stdout.strip()==gid
 allowed('select count(*) from public.reading_mail_outbox;',1,role='service_role')
 approve=lambda who,period,job:f"select public.decide_reading_request('{who}','{gid}','approved',now()+interval '{period}','{'c'*64}','{job}','encrypted-test-payload');"
 job=str(uuid.uuid4())
 denied(approve(alice,'1 hour',job),role='service_role');denied(approve(owner,'91 days',job),role='service_role')
 sql(approve(owner,'1 hour',job),'service_role')
 sql(approve(owner,'1 hour',job),'service_role')
 allowed('select count(*) from public.reading_grants;',1,role='service_role')
 allowed("select count(*) from public.reading_grants where token_hash='"+'c'*64+"';",1,role='service_role')
 allowed("select count(*) from public.claim_reading_mail(null);",2,role='service_role')
 allowed("select count(*) from public.claim_reading_mail(null);",0,role='service_role')
 sql(f"select public.finish_reading_mail('{job}',true,null);",'service_role')
 allowed(f"select count(*) from public.reading_mail_outbox where id='{job}' and payload_encrypted is null and status='sent';",1,role='service_role')
 sql(f"select public.decide_reading_request('{owner}','{gid}','revoked',null,null,'{uuid.uuid4()}',null);",'service_role')
 allowed('select count(*) from public.reading_grants where revoked_at is null;',0,role='service_role')
 denied(guest('guest@example.test'),role='service_role')
 for n in range(4):sql(guest(f'rate{n}@example.test'),'service_role')
 denied(guest('rate5@example.test'),role='service_role')
 print('PASS guest migration preservation, owner-only RLS, service-only RPCs, duplicate/rate limits, approval, hashed grants, revocation and mail claiming.')
 print('PASS PostgreSQL migration, verified identity, owner-only decisions/uploads, cross-reader isolation, private Storage, expiry validation, revocation and duplicate requests.')
finally:
 command(['dropdb','-U','postgres','--if-exists',db])
