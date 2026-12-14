"""Browser checks; run with the repository served at http://127.0.0.1:8768/."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import os,json,time
base=os.environ.get('RLK_BASE_URL','http://127.0.0.1:8768/')
work=Path('/workspace/work/document-library');work.mkdir(exist_ok=True)
masters={'id':'masters-thesis','title':'Physics-Guided Descriptor Modeling of MXene for Thermal, Photothermal, and Electrochemical Applications','category':'Master’s thesis','year':2026,'description':'Materials preparation and characterization with physics-guided modelling.','published':True}
catalog=[masters];requests=[];files=[];calls=[]
def configure(pg,is_owner=False):
 pg.route('**/document-library-config.js*',lambda r:r.fulfill(content_type='application/javascript',body="window.RLK_DOCUMENT_LIBRARY={supabaseUrl:'https://library-test.supabase.co',publishableKey:'sb_publishable_test'}"))
 def api(route):
  q=route.request;url=q.url;method=q.method;calls.append((url,method));data=None
  if method=='OPTIONS':route.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,prefer,x-upsert','Access-Control-Allow-Methods':'GET,POST,DELETE'});return
  if '/auth/v1/otp' in url:data={}
  elif '/auth/v1/verify' in url:data={'access_token':'owner-token' if is_owner else 'reader-token','expires_in':3600,'user':{'email':'owner@example.test' if is_owner else 'reader@example.test'}}
  elif '/auth/v1/logout' in url:route.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*'});return
  elif '/rpc/is_library_owner' in url:data=is_owner
  elif '/rpc/request_document_access' in url:
   body=q.post_data_json;assert body['p_document_id']=='masters-thesis';assert body['p_name']=='Reader Name';requests[:]=[{'id':'request-1','document_id':'masters-thesis','email':'reader@example.test','requester_name':'Reader Name','affiliation':'Test University','purpose':body['p_purpose'],'status':'pending','requested_at':'2026-12-14T12:00:00Z','expires_at':None}];data='request-1'
  elif '/rpc/review_document_request' in url:
   body=q.post_data_json;assert is_owner;requests[0]['status']=body['p_decision'];requests[0]['expires_at']=body['p_expires_at'];data=None
  elif '/document_catalog' in url:
   if method=='POST':catalog.append(q.post_data_json);data=None
   else:data=catalog
  elif '/document_requests?' in url:data=requests
  elif '/document_files' in url:
   if method=='POST':files[:]=[q.post_data_json];data=None
   else:data=files
  elif '/storage/v1/object/research-documents/' in url:
   assert is_owner and method=='POST';assert q.post_data_buffer.startswith(b'%PDF-');data={'Key':'private-file'}
  else:raise AssertionError(url)
  route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body=json.dumps(data))
 pg.route('https://library-test.supabase.co/**',api)
def signin(pg,email):
 pg.get_by_label('Email address',exact=True).fill(email);pg.get_by_role('button',name='Send verification code',exact=True).click();pg.get_by_label('Verification code',exact=True).fill('123456');pg.get_by_role('button',name='Verify email',exact=True).click();expect(pg.locator('#session-panel')).to_be_visible()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);errors=[]
 for w in [320,390,1440,1920]:
  pg=b.new_page(viewport={'width':w,'height':1000},reduced_motion='reduce');pg.on('pageerror',lambda e:errors.append(str(e)))
  for path in ['documents.html','document-admin.html']:
   pg.route('**/document-library-config.js*',lambda r:r.fulfill(content_type='application/javascript',body="window.RLK_DOCUMENT_LIBRARY={enabled:false,supabaseUrl:'https://library-test.supabase.co',publishableKey:'sb_publishable_test'}"));pg.goto(base+path,wait_until='networkidle');assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),(w,path);expect(pg.locator('#library-access')).to_be_hidden()
   if path=='documents.html':
    expect(pg.locator('[data-request]')).to_have_count(2);assert all(x.startswith('mailto:') for x in pg.locator('[data-request]').evaluate_all('(ns)=>ns.map(n=>n.getAttribute("href"))'))
    if w in [390,1440]:pg.screenshot(path=str(work/f'catalog-{w}.png'),full_page=True)
   else:expect(pg.locator('#owner-workspace')).to_be_hidden();expect(pg.locator('meta[name=robots]')).to_have_attribute('content','noindex,nofollow')
  pg.close()
 print('PASS responsive public catalog, honest email fallback and inactive owner workspace',flush=True)
 reader=b.new_page(viewport={'width':390,'height':900});reader.on('pageerror',lambda e:errors.append(str(e)));configure(reader);reader.goto(base+'documents.html',wait_until='networkidle');reader.get_by_role('link',name='Sign in to request').click();signin(reader,'reader@example.test');expect(reader.locator('#request-dialog')).to_be_visible();reader.get_by_label('Full name',exact=True).fill('Reader Name');reader.get_by_label('Institution or affiliation',exact=True).fill('Test University');reader.get_by_label('Purpose of your request',exact=True).fill('I would like to read the methods for academic discussion.');reader.get_by_role('button',name='Submit request',exact=True).click();expect(reader.locator('.document-availability')).to_have_text('Request under review')
 owner=b.new_page(viewport={'width':1440,'height':1000});owner.on('pageerror',lambda e:errors.append(str(e)));configure(owner,True);owner.goto(base+'document-admin.html',wait_until='networkidle');signin(owner,'owner@example.test');expect(owner.locator('#owner-workspace')).to_be_visible();owner.get_by_role('button',name='Approve access',exact=True).click();expect(owner.locator('#owner-message')).to_have_text('Access decision saved.');expect(owner.locator('.request-state')).to_have_text('approved');assert owner.get_by_role('link',name='Notify reader by email').get_attribute('href').startswith('mailto:')
 reader.get_by_role('button',name='Refresh access',exact=True).click();expect(reader.get_by_role('button',name='Open document',exact=False)).to_be_visible()
 pdf=work/'test-private.pdf';pdf.write_bytes(b'%PDF-1.4\nprivate test fixture\n%%EOF');owner.locator('#upload-pdf').set_input_files(str(pdf));owner.get_by_role('button',name='Upload privately',exact=True).click();expect(owner.locator('#upload-message')).to_contain_text('private storage');assert files[0]['storage_path'].startswith('masters-thesis/')
 owner.locator('#catalog-id').fill('test-report');owner.locator('#catalog-year').fill('2026');owner.locator('#catalog-title-input').fill('<img src=x onerror=alert(1)> Report');owner.locator('#catalog-description').fill('A methods description for this test report.');owner.get_by_role('button',name='Add to public catalog',exact=True).click();expect(owner.locator('#catalog-message')).to_contain_text('Public catalog entry added');owner.screenshot(path=str(work/'owner-connected.png'),full_page=True);owner.set_viewport_size({'width':390,'height':1000});assert owner.evaluate('document.documentElement.scrollWidth<=innerWidth');owner.screenshot(path=str(work/'owner-mobile.png'),full_page=True)
 reader.get_by_role('button',name='Refresh access',exact=True).click();expect(reader.locator('#test-report h2')).to_have_text('<img src=x onerror=alert(1)> Report');expect(reader.locator('#test-report img')).to_have_count(0)
 owner.get_by_role('button',name='Revoke access',exact=True).click();expect(owner.locator('.request-state')).to_have_text('revoked');reader.get_by_role('button',name='Refresh access',exact=True).click();expect(reader.get_by_role('button',name='Open document',exact=False)).to_have_count(0)
 reader.get_by_role('button',name='Sign out',exact=True).click();expect(reader.locator('#session-panel')).to_be_hidden();owner.get_by_role('button',name='Sign out',exact=True).click();expect(owner.locator('#owner-workspace')).to_be_hidden()
 intruder=b.new_page();configure(intruder,False);intruder.goto(base+'document-admin.html',wait_until='networkidle');signin(intruder,'reader@example.test');expect(intruder.locator('#auth-message')).to_contain_text('does not have owner access');expect(intruder.locator('#owner-workspace')).to_be_hidden()
 assert not errors,errors
 print('PASS email-code flow, request, approval, private PDF upload, revocation, owner gate and safe rendering (mock backend; SQL/Edge security tested separately).',flush=True)
 b.close()
