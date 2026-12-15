"""PDF.js reader: continuous pages, full screen, expiry, no native PDF toolbar."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import json,time,fitz,re
base='http://127.0.0.1:8768/'
work=Path('/workspace/work/library-guest');work.mkdir(exist_ok=True)
doc=fitz.open()
for i in range(12):
 page=doc.new_page();page.insert_text((72,72),f'Reading room test - page {i+1}')
 if i in [4,8]:page.insert_text((72,300),'Jatropha fuel blend improves emission performance.')
 if i==8:page.insert_text((72,400),'A second Jatropha fuel blend sample.')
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
  pg.goto(base+'document-reader.html#t='+'x'*43,wait_until='networkidle');expect(pg.locator('#reading-page-count')).to_have_text('1 / 12');expect(pg.locator('[data-page="1"] .reading-accessible')).to_contain_text('page 1');assert pg.evaluate('location.hash')=='';assert pg.locator('iframe,embed,object').count()==0
  assert pg.get_by_role('button',name=re.compile('download|print|previous|next',re.I)).count()==0
  assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
  stage=pg.locator('#reading-stage');assert stage.evaluate('(n)=>n.scrollHeight>n.clientHeight*5')
  stage.evaluate('(n)=>{n.scrollTop=n.scrollHeight}')
  expect(pg.locator('#reading-page-count')).to_have_text('12 / 12');expect(pg.locator('[data-page="12"] .reading-accessible')).to_contain_text('page 12');expect(pg.locator('[data-page="1"]')).not_to_have_attribute('data-ready','')
  assert pg.locator('#reading-stage canvas').evaluate_all('(ns)=>ns.filter(n=>n.width>0).length')<8
  stage.evaluate('(n)=>{n.scrollTop=0}');expect(pg.locator('#reading-page-count')).to_have_text('1 / 12');expect(pg.locator('[data-page="1"] .reading-accessible')).to_contain_text('page 1')
  pg.get_by_role('button',name='Full screen',exact=True).click();expect(pg.locator('#reading-fullscreen')).to_have_attribute('aria-pressed','true');pg.wait_for_timeout(350)
  assert pg.locator('#reading-viewer').evaluate('(n)=>Math.abs(n.getBoundingClientRect().height-innerHeight)<3')
  expect(pg.locator('[data-page="1"]')).to_have_attribute('data-ready','');pg.screenshot(path=str(work/f'reader-scroll-fullscreen-{width}.png'))
  pg.get_by_role('button',name='Exit full screen',exact=True).click();expect(pg.locator('#reading-fullscreen')).to_have_attribute('aria-pressed','false')
  pg.locator('#reading-zoom').select_option('1.5');expect(pg.locator('[data-page="1"]')).to_have_attribute('data-ready','');assert stage.evaluate('(n)=>n.scrollWidth>n.clientWidth')
  pg.locator('#reading-zoom').select_option('page');expect(pg.locator('[data-page="1"]')).to_have_attribute('data-ready','');assert pg.locator('[data-page="1"]').evaluate('(n)=>n.clientHeight<=document.querySelector("#reading-stage").clientHeight')
  # Browsers without the Fullscreen API get an expanded, full-window reader.
  pg.evaluate('document.querySelector("#reading-viewer").requestFullscreen=undefined')
  pg.get_by_role('button',name='Full screen',exact=True).click();expect(pg.locator('#reading-viewer')).to_have_class(re.compile('is-expanded'));pg.keyboard.press('Escape');expect(pg.locator('#reading-fullscreen')).to_have_attribute('aria-pressed','false')
  pg.get_by_role('button',name='Search this document',exact=True).click();expect(pg.get_by_role('search',name='Search this document')).to_be_visible()
  pg.get_by_label('Find in document',exact=True).fill('JATROPHA fuel blend')
  expect(pg.locator('#reading-search-status')).to_have_text('1 of 3 matches · Page 5')
  expect(pg.locator('[data-page="5"] .reading-match.is-active')).to_have_count(1)
  expect(pg.locator('[data-page="5"]')).to_have_attribute('data-ready','')
  assert pg.locator('[data-page="5"] .reading-match.is-active').evaluate('(n)=>{const a=n.getBoundingClientRect(),b=document.querySelector("#reading-stage").getBoundingClientRect();return a.top>=b.top&&a.bottom<=b.bottom}')
  pg.get_by_role('button',name='Next match',exact=True).click();expect(pg.locator('#reading-search-status')).to_have_text('2 of 3 matches · Page 9')
  expect(pg.locator('[data-page="9"] .reading-match.is-active')).to_have_count(1)
  pg.get_by_label('Find in document',exact=True).press('Enter');expect(pg.locator('#reading-search-status')).to_have_text('3 of 3 matches · Page 9')
  pg.get_by_label('Find in document',exact=True).press('Enter');expect(pg.locator('#reading-search-status')).to_have_text('1 of 3 matches · Page 5')
  pg.get_by_role('button',name='Previous match',exact=True).click();expect(pg.locator('#reading-search-status')).to_have_text('3 of 3 matches · Page 9')
  pg.get_by_label('Find in document',exact=True).fill('no_such_text_123');expect(pg.locator('#reading-search-status')).to_have_text('No matches found. Try another word or phrase.');expect(pg.get_by_role('button',name='Next match',exact=True)).to_be_disabled()
  pg.get_by_label('Find in document',exact=True).fill('Jatropha');expect(pg.locator('#reading-search-status')).to_have_text('1 of 3 matches · Page 5')
  pg.get_by_role('button',name='Full screen',exact=True).click();expect(pg.locator('#reading-fullscreen')).to_have_attribute('aria-pressed','true');expect(pg.get_by_label('Find in document',exact=True)).to_be_visible()
  expect(pg.locator('[data-page="5"] .reading-match.is-active')).to_have_count(1);pg.screenshot(path=str(work/f'reader-search-fullscreen-{width}.png'))
  pg.get_by_role('button',name='Exit full screen',exact=True).click();expect(pg.locator('#reading-fullscreen')).to_have_attribute('aria-pressed','false')
  pg.get_by_role('button',name='Close document search',exact=True).click();expect(pg.locator('#reading-search-panel')).to_be_hidden();expect(pg.locator('.reading-match')).to_have_count(0)
  pg.keyboard.press('Control+f');expect(pg.get_by_label('Find in document',exact=True)).to_be_focused();pg.keyboard.press('Escape');expect(pg.locator('#reading-search-panel')).to_be_hidden()
  pg.get_by_role('button',name='Search this document',exact=True).click();pg.get_by_label('Find in document',exact=True).fill('Jatropha');expect(pg.locator('#reading-search-status')).to_have_text('1 of 3 matches · Page 5')
  assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
  pg.screenshot(path=str(work/f'reader-scroll-{width}.png'),full_page=True)
  pg.emulate_media(media='print');assert not pg.locator('#reading-stage canvas').first.is_visible();pg.emulate_media(media='screen')
  if width==390:
   state['expires']=time.time()+1.5;pg.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
  else:
   pg.get_by_role('button',name='Full screen',exact=True).click();state['revoked']=True;pg.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
  expect(pg.locator('#reading-viewer')).to_be_hidden(timeout=10000);assert pg.locator('#reading-stage canvas').count()==0;assert pg.locator('.reading-page-slot .reading-accessible').count()==0;assert pg.locator('#reading-search-input').input_value()=='';assert pg.locator('#reading-search-status').text_content()=='';assert pg.locator('.reading-match').count()==0;assert pg.evaluate('document.fullscreenElement===null');pg.close()
 assert not errors,errors
 b.close();print('PASS continuous scrolling, lazy rendering, mobile layout, full screen and fallback, zoom, no previous/next or print/download controls, document search with highlights and navigation, expiry and revocation clearing.')
