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

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);errors=[]
 for width in [390,1440]:
  page=browser.new_page(viewport={'width':width,'height':1000},reduced_motion='reduce');page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda dialog:dialog.accept())
  state={'vault':None,'vault_reads':0,'entries':{},'files':{},'cleanup':{},'network':[]};backend(page,state);page.clock.install()
  page.goto('http://127.0.0.1:8768/personal.html',wait_until='networkidle');expect(page.locator('#auth-panel')).to_be_visible();expect(page.locator('.rlk-language-switch a')).to_have_count(0)
  sign_in(page);expect(page.locator('#vault-title')).to_have_text('Create your private journal');page.get_by_label('Journal passphrase',exact=True).fill(password);page.get_by_label('Confirm passphrase',exact=True).fill(password);page.get_by_role('button',name='Create encrypted journal',exact=True).click();expect(page.locator('#private-workspace')).to_be_visible()
  page.get_by_role('button',name='Write journal',exact=True).click();page.get_by_label('Title',exact=True).fill('A personal day');page.get_by_label('Your thoughts',exact=True).fill(secret+' <img src=x onerror=alert(1)>');page.get_by_label('How are you feeling?',exact=True).select_option('Calm');page.get_by_role('button',name='Save privately',exact=True).click();expect(page.locator('.entry-body')).to_contain_text(secret);assert page.locator('.entry-body img').count()==0
  page.get_by_role('button',name='＋ Task',exact=True).click();page.get_by_label('Title',exact=True).fill(task);page.get_by_role('button',name='Save privately',exact=True).click();expect(page.locator('.personal-task-label')).to_contain_text(task)
  page.locator('.personal-task-label input').check();expect(page.locator('[data-type="task"]')).to_have_attribute('data-completed','true')
  page.get_by_role('button',name='Add photos',exact=True).click();page.locator('#photo-files').set_input_files({'name':filename,'mimeType':'image/png','buffer':png});page.get_by_label('Caption or memory',exact=True).fill('A private photo memory');page.get_by_role('button',name='Upload privately',exact=True).click();expect(page.locator('.personal-entry[data-type="photo"]')).to_have_count(1)
  assert len(state['files'])==1 and list(state['files'].values())[0][0]==1 and len(list(state['files'].values())[0])==len(png)+29
  sent=b''.join(state['network']);assert not any(value.encode()in sent for value in [password,secret,task,filename,'A private photo memory'])
  page.get_by_role('button',name='View photo',exact=True).click();expect(page.locator('#photo-display img')).to_be_visible();assert page.locator('#photo-display img').get_attribute('src').startswith('blob:');page.get_by_role('button',name='Close',exact=True).last.click()
  page.get_by_role('button',name='Add photos',exact=True).click();page.locator('#photo-files').set_input_files({'name':filename,'mimeType':'image/png','buffer':png});page.get_by_role('button',name='Upload privately',exact=True).click();expect(page.locator('#personal-notice')).to_contain_text('already saved');assert len(state['files'])==1
  page.get_by_label('Search your entries',exact=True).fill('Private feeling');expect(page.locator('.personal-entry')).to_have_count(1);page.get_by_label('Search your entries',exact=True).fill('')
  state['conflict']=True;page.locator('[data-type="journal"]').get_by_role('button',name='Edit',exact=True).click();page.get_by_label('Your thoughts',exact=True).fill('a conflicting edit');page.get_by_role('button',name='Save privately',exact=True).click();expect(page.locator('#editor-message')).to_contain_text('changed in another window');page.locator('#close-editor').click();state['conflict']=False
  page.screenshot(path=str(work/f'dashboard-{width}.png'),full_page=True)
  page.get_by_role('button',name='Lock journal',exact=True).click();expect(page.locator('#private-workspace')).to_be_hidden();assert secret not in page.locator('body').inner_text();assert task not in page.locator('body').inner_text();assert page.locator('#entry-body').input_value()=='';assert page.locator('#photo-display img').count()==0
  storage=page.evaluate('JSON.stringify({local:localStorage,session:sessionStorage})');assert not any(value in storage for value in [password,secret,task,filename])
  page.get_by_label('Journal passphrase',exact=True).fill('a different invalid passphrase');page.get_by_role('button',name='Unlock journal',exact=True).click();expect(page.locator('#personal-notice')).to_contain_text('did not unlock');expect(page.locator('#private-workspace')).to_be_hidden()
  page.get_by_label('Journal passphrase',exact=True).fill(password);page.get_by_role('button',name='Unlock journal',exact=True).click();expect(page.locator('.entry-body').first).to_contain_text(secret)
  state['cleanup_fail']=True;page.locator('[data-type="photo"]').get_by_role('button',name='Delete',exact=True).click();expect(page.locator('[data-type="photo"]')).to_have_count(0);expect(page.locator('#personal-notice')).to_contain_text('cleanup will retry');assert len(state['cleanup'])==1
  page.reload(wait_until='networkidle');page.get_by_label('Journal passphrase',exact=True).fill(password);page.get_by_role('button',name='Unlock journal',exact=True).click();expect(page.locator('#private-workspace')).to_be_visible();page.wait_for_function('document.querySelector("#entry-list").children.length>0');page.wait_for_timeout(250);assert len(state['files'])==0 and len(state['cleanup'])==0
  page.clock.fast_forward(16*60*1000);expect(page.locator('#private-workspace')).to_be_hidden();expect(page.locator('#personal-notice')).to_contain_text('inactivity');assert secret not in page.locator('body').inner_text()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  print('PASS',width,'owner sign-in; real encryption before storage; tasks, journal, photos; deduplication; search; conflict protection; lock clears plaintext; wrong-passphrase rejection; durable cleanup; automatic lock',flush=True)
  page.close()
 # A verified but unrelated account cannot open the journal or fetch its ciphertext.
 page=browser.new_page(viewport={'width':390,'height':900});state={'vault':None,'vault_reads':0,'entries':{},'files':{},'cleanup':{},'network':[],'owner':False};backend(page,state);page.goto('http://127.0.0.1:8768/personal.html',wait_until='networkidle');sign_in(page);expect(page.locator('#personal-notice')).to_contain_text('does not have owner access');expect(page.locator('#private-workspace')).to_be_hidden();assert state['vault_reads']==0
 browser.close();assert not errors,errors
 print('PASS verified non-owner denied before any private data fetch')
