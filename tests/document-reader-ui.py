"""PDF.js reader: full page canvas, navigation, expiry, no native PDF toolbar."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import json,time,fitz,re
base='http://127.0.0.1:8768/'
work=Path('/workspace/work/library-guest');work.mkdir(exist_ok=True)
doc=fitz.open()
for i in range(3):
 page=doc.new_page();page.insert_text((72,72),f'Reading room test - page {i+1}')
pdf=doc.tobytes();doc.close()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);errors=[]
 for width in [390,1440]:
  pg=b.new_page(viewport={'width':width,'height':1000});pg.on('pageerror',lambda e:errors.append(str(e)));state={'revoked':False,'expires':time.time()+3600};seen=[]
  def backend(route):
   q=route.request
   headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey,content-type,x-reading-token,range','Access-Control-Expose-Headers':'Content-Length,Content-Range,Accept-Ranges','Cache-Control':'no-store'}
   if q.method=='OPTIONS':route.fulfill(status=204,headers=headers);return
   seen.append(q.url)
   if state['revoked']:route.fulfill(status=410,headers=headers,json={'error':'Your reading access has ended.'});return
   if q.method=='POST':
    import datetime
    route.fulfill(headers=headers,json={'title':'Private reader test','email':'reader@example.test','expiresAt':datetime.datetime.fromtimestamp(state['expires'],datetime.timezone.utc).isoformat(),'documentId':'masters-thesis'})
   else:
    assert q.headers.get('x-reading-token')=='x'*43
    span=re.match(r'bytes=(\d+)-(\d*)',q.headers.get('range',''))
    if span:
     lo=int(span[1]);hi=min(int(span[2]) if span[2] else len(pdf)-1,len(pdf)-1);headers.update({'Content-Range':f'bytes {lo}-{hi}/{len(pdf)}','Accept-Ranges':'bytes','Content-Length':str(hi-lo+1)});route.fulfill(status=206,headers=headers,content_type='application/pdf',body=pdf[lo:hi+1])
    else:headers.update({'Accept-Ranges':'bytes','Content-Length':str(len(pdf))});route.fulfill(headers=headers,content_type='application/pdf',body=pdf)
  pg.route('https://zfsksanbgtsqwghutkcy.supabase.co/functions/v1/library-workflow**',backend)
  pg.goto(base+'document-reader.html#t='+'x'*43,wait_until='networkidle');expect(pg.locator('#reading-page-count')).to_have_text('1 / 3');expect(pg.locator('#reading-accessible')).to_contain_text('page 1');assert pg.evaluate('location.hash')=='';assert pg.locator('iframe,embed,object').count()==0
  assert pg.get_by_role('button',name=re.compile('download|print',re.I)).count()==0
  assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
  pg.get_by_role('button',name='Next',exact=False).click();expect(pg.locator('#reading-page-count')).to_have_text('2 / 3');expect(pg.locator('#reading-accessible')).to_contain_text('page 2');pg.get_by_role('button',name='Previous',exact=False).click();expect(pg.locator('#reading-accessible')).to_contain_text('page 1')
  pg.screenshot(path=str(work/f'reader-{width}.png'),full_page=True)
  pg.emulate_media(media='print');assert not pg.locator('#reading-canvas').is_visible();pg.emulate_media(media='screen')
  state['expires']=time.time()+1.5;pg.evaluate('document.dispatchEvent(new Event("visibilitychange"))');expect(pg.locator('#reading-stage')).to_be_hidden(timeout=10000);assert pg.locator('#reading-canvas').get_attribute('width')=='0';assert pg.locator('#reading-accessible').text_content()=='';pg.close()
 assert not errors,errors
 b.close();print('PASS PDF canvas, mobile layout, previous/next, accessible text, no print/download controls, token fragment removal and expiry clearing.')
