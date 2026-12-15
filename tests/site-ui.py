"""Check shared page chrome and responsive layout using the local static server."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parents[1]
pages=[p.name for p in sorted(root.glob('*.html')) if 'data-rlk-header' in p.read_text()]
errors=[];issues=[];views=0
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [320,768,1440,1920]:
  page=browser.new_page(viewport={'width':width,'height':1000},reduced_motion='reduce',ignore_https_errors=True)
  baseline={}
  for file in pages:
   page.on('pageerror',lambda error,f=file:errors.append((f,str(error))))
   page.goto('http://127.0.0.1:8768/'+file,wait_until='domcontentloaded')
   expect(page.locator('.rlk-header')).to_have_attribute('data-menu-ready','')
   expect(page.locator('.rlk-language-bar')).to_have_count(1)
   result=page.evaluate('''()=>{
    const header=document.querySelector('.rlk-header'),brand=document.querySelector('.rlk-brand'),nav=document.querySelector('.rlk-nav a');
    return {background:getComputedStyle(document.body).backgroundColor,header:header.getBoundingClientRect().height,brand:getComputedStyle(brand).color,navSize:getComputedStyle(nav).fontSize,overflow:document.documentElement.scrollWidth>innerWidth,mainX:document.querySelector('main').getBoundingClientRect().x,h1:getComputedStyle(document.querySelector('main h1')).fontSize,compact:!!document.querySelector('.rlk-cube-mini')};
   }''')
   assert result['background']=='rgb(255, 255, 255)',(file,width,result)
   assert result['brand']=='rgb(23, 54, 94)',(file,width,result)
   assert result['navSize']=='14px',(file,width,result)
   kind='compact' if result['compact'] else 'hero'
   if kind not in baseline:baseline[kind]=result['header']
   assert abs(result['header']-baseline[kind])<1,(file,width,result['header'],baseline[kind])
   expect(page.locator('[data-rlk-cube][data-cube-ready]')).to_have_count(1)
   expect(page.locator('.rlk-cube-face')).to_have_count(6)
   assert result['compact']==(file!='index.html'),file
   if result['overflow']:issues.append((file,width,'horizontal overflow'))
   expect(page.locator('.rlk-nav a')).to_have_count(8)
   if width<=1100:
    page.get_by_role('button',name='Menu',exact=True).click();expect(page.locator('.rlk-nav')).to_be_visible();page.keyboard.press('Escape');expect(page.locator('.rlk-nav')).to_be_hidden()
   else:expect(page.locator('.rlk-nav')).to_be_visible()
   if file!='document-reader.html':
    expect(page.locator('footer.ui-footer')).to_have_count(1)
    expect(page.locator('.ui-footer-links a[href="documents.html"]')).to_have_count(1)
    assert page.locator('.ui-footer-inner').evaluate('(n)=>Math.abs(n.getBoundingClientRect().x-document.querySelector(".rlk-header-inner").getBoundingClientRect().x)<1')
   if file in ['documents.html','document-admin.html','document-reader.html','personal.html']:
    expect(page.locator('.rlk-language-switch a')).to_have_count(0)
    expect(page.locator('.rlk-language-current')).to_have_text('English')
   views+=1
  page.close()
 browser.close()
assert not issues,issues
assert not errors,errors
print(f'PASS shared colors, header heights, navigation, footer alignment, private canonical English and responsive layout across {views} page views.')
