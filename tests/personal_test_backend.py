"""Exercise real browser encryption, private UI, failure handling, and lock clearing with a mock backend."""
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlparse,parse_qs
from pathlib import Path
import datetime,json,time,base64
owner='11111111-1111-4111-8111-111111111111';password='A long test-only private journal passphrase'
secret='Private feeling sentinel 9d82';task='Private task sentinel 83ac';filename='private-photo-47e8.png'
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL7WQAAAABJRU5ErkJggg==')
work=Path('/workspace/work/personal-dashboard');work.mkdir(exist_ok=True)

def backend(page,state):
 def handle(route):
  request=route.request;path=urlparse(request.url).path;q=parse_qs(urlparse(request.url).query);method=request.method
  headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey,authorization,content-type,prefer,x-upsert','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Content-Type':'application/json'}
  def reply(data=None,status=200):route.fulfill(status=status,headers=headers,body=json.dumps(data) if data is not None else '')
  if method=='OPTIONS':reply(status=204);return
  if request.post_data_buffer:state['network'].append(request.post_data_buffer)
  if path.endswith('/otp'):
   assert request.post_data_json['create_user'] is False;reply({});return
  if path.endswith('/verify') or path.endswith('/token'):
   reply({'access_token':'owner-test-token','refresh_token':'test-refresh-token','expires_in':3600,'user':{'id':owner,'email':'owner@example.test'}});return
  if path.endswith('/logout'):reply(status=204);return
  assert request.headers.get('authorization')=='Bearer owner-test-token',(path,request.headers)
  if state.get('revoked'):reply({'message':'Unauthorized'},401);return
  if path.endswith('/user'):reply({'id':owner,'email':'owner@example.test'});return
  if path.endswith('/rpc/is_library_owner'):reply(state.get('owner',True));return
  if '/personal_vaults' in path:
   state['vault_reads']+=method=='GET'
   if method=='POST':
    assert state['vault'] is None;state['vault']=request.post_data_json;reply(None,201)
   else:reply([state['vault']] if state['vault'] else [])
   return
  if '/personal_file_deletions' in path:
   if method=='GET':reply([v for v in state['cleanup'].values() if v['not_before']<=datetime.datetime.now(datetime.timezone.utc).isoformat()])
   elif method=='POST':
    data=request.post_data_json;state['cleanup'][data['entry_id']]={**data,'not_before':(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=1)).isoformat()};reply(None,201)
   elif method=='DELETE':state['cleanup'].pop(q['entry_id'][0][3:],None);reply(status=204)
   return
  if '/personal_entries' in path:
   if method=='GET':
    rows=list(state['entries'].values())
    if 'id'in q:rows=[r for r in rows if r['id']==q['id'][0][3:]]
    offset=int(q.get('offset',['0'])[0]);reply(rows[offset:offset+500]);return
   if method=='POST':
    row=request.post_data_json;assert set(row)=={'id','owner_id','vault_id','version','payload'}
    assert row['owner_id']==owner and row['vault_id']==state['vault']['id']
    now=datetime.datetime.now(datetime.timezone.utc).isoformat();row={**row,'created_at':now,'updated_at':now};state['entries'][row['id']]=row;reply([row],201);return
   identity=q['id'][0][3:];row=state['entries'].get(identity)
   if not row or state.get('conflict') or q['updated_at'][0][3:]!=row['updated_at']:reply([]);return
   if method=='PATCH':
    assert set(request.post_data_json)=={'payload'};row={**row,**request.post_data_json,'updated_at':datetime.datetime.now(datetime.timezone.utc).isoformat()};state['entries'][identity]=row;reply([row]);return
   if method=='DELETE':
    del state['entries'][identity];state['cleanup'][identity]={'owner_id':owner,'entry_id':identity,'not_before':datetime.datetime.now(datetime.timezone.utc).isoformat()};reply([row]);return
  if '/storage/v1/object' in path:
   if method=='POST':
    assert request.headers['content-type']=='application/octet-stream';state['files'][path.split('/personal-vault/')[1]]=request.post_data_buffer;reply({});return
   if method=='GET':
    data=state['files'][path.split('/personal-vault/')[1]];route.fulfill(headers={**headers,'Content-Type':'application/octet-stream'},body=data);return
   if method=='DELETE':
    if state.get('cleanup_fail'):
     state['cleanup_fail']=False;reply({'message':'Temporary storage failure'},500);return
    for prefix in request.post_data_json['prefixes']:state['files'].pop(prefix,None)
    reply([]);return
  raise AssertionError((method,path))
 page.route('https://zfsksanbgtsqwghutkcy.supabase.co/**',handle)

def sign_in(page):
 page.get_by_label('Email address',exact=True).fill('owner@example.test');page.get_by_role('button',name='Send sign-in code',exact=True).click();page.get_by_label('Email code',exact=True).fill('12345678');page.get_by_role('button',name='Sign in',exact=True).click()

