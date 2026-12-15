"""Check the full and compact cubes against clipping and broken pointer navigation."""
from playwright.sync_api import sync_playwright, expect
from PIL import Image
from io import BytesIO

FRAME_CHECK = r'''stage => {
 const object=stage.querySelector('.rlk-cube-object'),rotation=new DOMMatrix(getComputedStyle(object).transform);
 const geometry=RLKCubeGeometry.projectFrame({rotation:['m11','m12','m13','m21','m22','m23','m31','m32','m33'].map(k=>rotation[k]),half:parseFloat(getComputedStyle(object).width)/2,perspective:parseFloat(getComputedStyle(stage).perspective),width:stage.clientWidth,height:stage.clientHeight,bondDiameter:4,atomSize:parseFloat(getComputedStyle(stage.querySelector('.rlk-cube-node')).getPropertyValue('--atom-size'))});
 return geometry.nodes.every(n=>n.x-n.radius>=0&&n.x+n.radius<=stage.clientWidth&&n.y-n.radius>=0&&n.y+n.radius<=stage.clientHeight);
}'''

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 errors=[]
 for file in ['index.html','research.html']:
  for width in [320,390,768,1101,1280,1576,1920]:
   page=browser.new_page(viewport={'width':width,'height':1000},device_scale_factor=3 if width<500 else 1,reduced_motion='reduce',has_touch=width<500,is_mobile=width<500)
   page.on('pageerror',lambda error:errors.append(str(error)))
   page.goto('http://127.0.0.1:8768/'+file,wait_until='networkidle')
   panel=page.locator('[data-rlk-cube]');stage=panel.locator('.rlk-cube-stage');obj=panel.locator('.rlk-cube-object')
   expect(panel).to_have_attribute('data-cube-frame','canvas')
   stage.scroll_into_view_if_needed();stage.focus();page.keyboard.press('Home')
   if width in [390,1576]:
    # Isolate each photograph so colored letters or neighboring faces cannot mask a lost texture.
    style=page.add_style_tag(content='.rlk-face-reading,.rlk-cube-frame{visibility:hidden!important}.rlk-cube-face:not([data-photo-face]) .rlk-cube-photo{visibility:hidden!important}')
    for side,keys in [('front',[]),('top',['ArrowUp']*4),('right',['ArrowLeft']*5)]:
     page.keyboard.press('Home')
     for key in keys:page.keyboard.press(key)
     panel.locator('.rlk-cube-face').evaluate_all('(ns)=>ns.forEach(n=>n.removeAttribute("data-photo-face"))')
     panel.locator('.rlk-cube-'+side).evaluate('(n)=>n.setAttribute("data-photo-face","")')
     image=Image.open(BytesIO(panel.locator('.rlk-cube-'+side+' .rlk-cube-photo').screenshot())).convert('RGB')
     pixels=image.get_flattened_data() if hasattr(image,'get_flattened_data') else image.getdata()
     colored=sum(max(pixel)-min(pixel)>35 for pixel in pixels)
     assert colored>image.width*image.height*.008,(file,width,side,'photograph disappeared',colored)
    style.evaluate('(n)=>n.remove()')
    panel.locator('.rlk-cube-face').evaluate_all('(ns)=>ns.forEach(n=>n.removeAttribute("data-photo-face"))')
    print('PASS',file,width,'Research, Learning and Knowledge photographs stay visible after rotation',flush=True)
   # The fitted frame must stay inside its canvas at arbitrary manual angles.
   failure=stage.evaluate('''(stage,check)=>{
    const valid=eval('('+check+')'),key=k=>stage.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
    for(let row=0;row<14;row++){
     key(row<7?'ArrowUp':'ArrowDown');
     for(let col=0;col<30;col++){key('ArrowRight');if(!valid(stage))return {row,col};}
    }
    return null;
   }''',FRAME_CHECK)
   assert failure is None,(file,width,failure)
   page.keyboard.press('Home')
   if file=='index.html':
    assert page.locator('.identity-heading').evaluate('(n)=>n.getBoundingClientRect().bottom<=document.querySelector(".rlk-cube-stage").getBoundingClientRect().top'),width
   else:
    assert page.locator('.rlk-brand').evaluate('(n)=>n.getBoundingClientRect().right<=document.querySelector(".rlk-cube-stage").getBoundingClientRect().left'),width
   box=stage.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
   before=obj.get_attribute('style');page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+45,y+20,steps=8);page.mouse.up()
   expect(panel).to_have_attribute('data-cube-control','manual')
   assert obj.get_attribute('style')!=before,(file,width,'drag did not rotate')
   assert page.url.endswith(file),(file,width,'drag followed a link')
   after=obj.get_attribute('style');page.mouse.move(0,0);page.wait_for_timeout(50);assert obj.get_attribute('style')==after
   stage.focus();page.keyboard.press('Home');panel.locator('.rlk-cube-front').click();page.wait_for_url('**/research.html')
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(file,width,'page overflow')
   print('PASS',file,width,'frame fits 420 orientations; name is clear; drag, stable release and face link work',flush=True)
   page.close()
 # A real touch swipe on the compact cube rotates without following a link.
 page=browser.new_page(viewport={'width':390,'height':900},is_mobile=True,has_touch=True,reduced_motion='reduce')
 page.goto('http://127.0.0.1:8768/research.html',wait_until='networkidle')
 panel=page.locator('[data-rlk-cube]');stage=panel.locator('.rlk-cube-stage');stage.focus();page.keyboard.press('Home')
 box=panel.locator('.rlk-cube-front').bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
 cdp=page.context.new_cdp_session(page)
 cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
 before=panel.locator('.rlk-cube-object').get_attribute('style')
 for step in range(1,9):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+step*5,'y':y+step*2}]})
 cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
 assert panel.locator('.rlk-cube-object').get_attribute('style')!=before
 assert page.url.endswith('research.html')
 stage.focus();page.keyboard.press('Home');panel.locator('.rlk-cube-right').tap();page.wait_for_url('**/publications.html')
 print('PASS compact cube real touch swipe and separate tap navigation',flush=True)
 # Compact cubes animate automatically, then honor the visitor's motion preference.
 for width in [390,1440]:
  auto=browser.new_page(viewport={'width':width,'height':900})
  auto.clock.install(time=1000000000000);auto.clock.pause_at(1000000000000)
  auto.goto('http://127.0.0.1:8768/contact.html',wait_until='networkidle')
  auto.wait_for_function("document.querySelector('[data-rlk-cube]').dataset.cubeState==='running'")
  before=auto.locator('.rlk-cube-object').get_attribute('style');auto.clock.run_for(9000)
  assert auto.locator('.rlk-cube-object').get_attribute('style')!=before
  auto.emulate_media(reduced_motion='reduce');expect(auto.locator('[data-rlk-cube]')).to_have_attribute('data-cube-state','paused')
  print('PASS compact automatic rotation and reduced motion',width,flush=True)
  auto.close()
 browser.close()
 assert not errors,errors
