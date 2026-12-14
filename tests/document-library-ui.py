"""Guest requests and owner administration, with mocked API and real browser layout."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import os,json
base=os.environ.get('RLK_BASE_URL','http://127.0.0.1:8768/')
work=Path('/workspace/work/library-guest');work.mkdir(exist_ok=True)
masters={'id':'masters-thesis','title':'Physics-Guided Descriptor Modeling of MXene for Thermal, Photothermal, and Electrochemical Applications','category':'Master’s thesis','year':2026,'description':'Materials preparation and characterization with physics-guided modelling.','published':True}
catalog=[masters];requests=[];files=[];calls=[]
def configure(pg,is_owner=False):
 pg.route('**/document-library-config.js*',lambda r:r.fulfill(content_type='application/javascript',body="window.RLK_DOCUMENT_LIBRARY={supabaseUrl:'https://library-test.supabase.co',publishableKey:'sb_publishable_test'}"))
 def api(route):
  q=route.request;url=q.url;method=q.method;calls.append((url,method));data=None
  if method=='OPTIONS':route.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,prefer,x-upsert','Access-Control-Allow-Methods':'GET,POST,DELETE'});return
  if '/auth/v1/otp' in url:data={}
  elif '/auth/v1/verify' in url:data={'access_token':'owner-token','expires_in':3600,'user':{'email':'owner@example.test'}}
  elif '/auth/v1/logout' in url:route.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*'});return
  elif '/rpc/is_library_owner' in url:data=is_owner
  elif '/functions/v1/library-workflow' in url:
   body=q.post_data_json
   if body['action']=='request':
    assert 'Authorization' not in q.headers
    assert body['name']=='Reader Name' and body['email']=='reader@example.test'
    requests[:]=[{'id':'11111111-1111-4111-8111-111111111111','document_id':'masters-thesis','email':body['email'],'requester_name':body['name'],'affiliation':body['affiliation'],'purpose':body['purpose'],'status':'pending','requested_at':'2026-12-14T12:00:00Z','expires_at':None}]
    data={'message':'Request submitted. If approved, a private reading link will be emailed to you.'}
   elif body['action']=='review':
    assert is_owner and q.headers.get('authorization')=='Bearer owner-token'
    requests[0]['status']=body['decision'];requests[0]['expires_at']='2099-01-01T12:00:00Z' if body['decision']=='approved' else None;requests[0]['approval_emailed_at']='2026-12-14T12:01:00Z';data={'emailSent':True}
   else:raise AssertionError(body)
  elif '/document_catalog' in url:
   if method=='POST':catalog.append(q.post_data_json);data=None
   else:data=catalog
  elif '/reading_requests?' in url:data=requests
  elif '/document_files' in url:
   if method=='POST':files[:]=[q.post_data_json];data=None
   else:data=files
  elif '/storage/v1/object/research-documents/' in url:
   assert is_owner and method=='POST';assert q.post_data_buffer.startswith(b'%PDF-');data={'Key':'private-file'}
  else:raise AssertionError(url)
  route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body=json.dumps(data))
 pg.route('https://library-test.supabase.co/**',api)
def signin(pg):
 pg.get_by_label('Email address',exact=True).fill('owner@example.test');pg.get_by_role('button',name='Send verification code',exact=True).click();pg.get_by_label('Verification code',exact=True).fill('12345678');pg.get_by_role('button',name='Verify email',exact=True).click();expect(pg.locator('#session-panel')).to_be_visible()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);errors=[]
 for w in [320,390,1440,1920]:
  pg=b.new_page(viewport={'width':w,'height':1000});pg.on('pageerror',lambda e:errors.append(str(e)));configure(pg)
  pg.goto(base+'documents.html',wait_until='networkidle');assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth');expect(pg.locator('#email-form')).to_have_count(0)
  pg.get_by_role('button',name='Request access').click();expect(pg.locator('#request-dialog')).to_be_visible();assert pg.evaluate('document.querySelector("#request-dialog").getBoundingClientRect().width<=innerWidth');pg.get_by_role('button',name='Close',exact=True).click();pg.close()
 reader=b.new_page(viewport={'width':390,'height':900});reader.on('pageerror',lambda e:errors.append(str(e)));configure(reader);reader.goto(base+'documents.html',wait_until='networkidle');reader.get_by_role('button',name='Request access').click();reader.get_by_label('Full name',exact=True).fill('Reader Name');reader.get_by_label('Email address',exact=True).fill('reader@example.test');reader.get_by_label('Purpose of your request',exact=True).fill('I would like to read the methods for academic discussion.');reader.get_by_role('button',name='Submit request',exact=True).click();expect(reader.locator('#request-dialog')).not_to_be_visible();expect(reader.locator('#library-notice')).to_contain_text('Request submitted');assert not any('/auth/' in url for url,_ in calls)
 owner=b.new_page(viewport={'width':1440,'height':1000});owner.on('pageerror',lambda e:errors.append(str(e)));configure(owner,True);owner.goto(base+'document-admin.html',wait_until='networkidle');signin(owner);expect(owner.locator('#owner-workspace')).to_be_visible();owner.get_by_role('button',name='Approve & email',exact=True).click();expect(owner.locator('#owner-message')).to_contain_text('emailed to the reader');expect(owner.locator('.request-state')).to_have_text('approved');expect(owner.get_by_role('button',name='Send new link')).to_be_visible();assert owner.get_by_role('link',name='Notify reader by email').count()==0
 pdf=work/'test-private.pdf';pdf.write_bytes(b'%PDF-1.4\nprivate test fixture\n%%EOF');owner.locator('#upload-pdf').set_input_files(str(pdf));owner.get_by_role('button',name='Upload privately',exact=True).click();expect(owner.locator('#upload-message')).to_contain_text('private storage');assert files[0]['storage_path'].startswith('masters-thesis/')
 owner.locator('#catalog-id').fill('test-report');owner.locator('#catalog-year').fill('2026');owner.locator('#catalog-title-input').fill('<img src=x onerror=alert(1)> Report');owner.locator('#catalog-description').fill('A methods description for this test report.');owner.get_by_role('button',name='Add to public catalog',exact=True).click();expect(owner.locator('#catalog-message')).to_contain_text('Public catalog entry added');owner.screenshot(path=str(work/'owner-connected.png'),full_page=True);owner.set_viewport_size({'width':390,'height':1000});assert owner.evaluate('document.documentElement.scrollWidth<=innerWidth');owner.screenshot(path=str(work/'owner-mobile.png'),full_page=True)
 reader.reload(wait_until='networkidle');expect(reader.locator('#test-report h2')).to_have_text('<img src=x onerror=alert(1)> Report');expect(reader.locator('#test-report img')).to_have_count(0)
 owner.get_by_role('button',name='Revoke access',exact=True).click();expect(owner.locator('.request-state')).to_have_text('revoked');owner.get_by_role('button',name='Sign out',exact=True).click();expect(owner.locator('#owner-workspace')).to_be_hidden()
 intruder=b.new_page();configure(intruder,False);intruder.goto(base+'document-admin.html',wait_until='networkidle');signin(intruder);expect(intruder.locator('#auth-message')).to_contain_text('does not have owner access');expect(intruder.locator('#owner-workspace')).to_be_hidden()
 assert not errors,errors
 print('PASS responsive guest form without account, automatic owner approval UI, private PDF upload, revocation, owner authentication and safe rendering.');b.close()
