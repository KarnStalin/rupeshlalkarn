"""Real editing behavior, encrypted formatting, legacy notes and context-specific notebook UI."""
from personal_test_backend import backend,sign_in,owner,password,sync_playwright,expect
from pathlib import Path
import datetime,json,uuid
out=Path('/workspace/work/personal-notebook');out.mkdir(exist_ok=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);errors=[]
 for width in [320,390,768,1440]:
  page=browser.new_page(viewport={'width':width,'height':1000},reduced_motion='reduce');page.clock.install();page.on('pageerror',lambda error:errors.append(str(error)));page.on('dialog',lambda dialog:dialog.accept())
  state={'vault':None,'vault_reads':0,'entries':{},'files':{},'cleanup':{},'network':[]};backend(page,state)
  page.goto('http://127.0.0.1:8768/personal.html',wait_until='networkidle');sign_in(page)
  page.get_by_label('Journal passphrase',exact=True).fill(password);page.get_by_label('Confirm passphrase',exact=True).fill(password);page.get_by_role('button',name='Create encrypted journal',exact=True).click();expect(page.locator('#private-workspace')).to_be_visible()
  page.get_by_role('button',name='Lab notebook',exact=True).click();expect(page.locator('#entry-dialog')).to_have_attribute('data-mode','lab');expect(page.locator('#entry-mood-field')).to_be_hidden();expect(page.locator('#writing-toolbar')).to_be_visible()
  page.get_by_label('Title',exact=True).fill('Laboratory repeatability record');page.get_by_label('Experiment / reference ID',exact=True).fill('EXP-042-private');page.get_by_label('Sample, material, or setup',exact=True).fill('Specimen A private');page.get_by_label('Objective',exact=True).fill('Check reproducibility privately.');page.get_by_label('Results, interpretation & next steps',exact=True).fill('Repeat with a second specimen.')
  body=page.get_by_label('Procedure & observations',exact=True);body.click();page.get_by_role('button',name='Numbered list',exact=True).click();page.keyboard.type('Prepare sample');page.keyboard.press('Enter');page.keyboard.type('Measure temperature');page.keyboard.press('Tab');page.keyboard.press('Enter');page.keyboard.type('Record reading');page.keyboard.press('Shift+Tab')
  expect(body.locator('ol ol')).to_have_count(1);page.get_by_label('Numbering style',exact=True).select_option('a');page.get_by_label('Start numbering at',exact=True).fill('3');page.get_by_label('Start numbering at',exact=True).press('Tab');page.get_by_role('button',name='Bold',exact=True).click();page.keyboard.type(' verified')
  expect(body.locator('ol').first).to_have_attribute('type','a');expect(body.locator('ol').first).to_have_attribute('start','3');expect(body.locator('strong,b')).to_contain_text('verified')
  assert page.locator('#entry-dialog').evaluate('(n)=>n.scrollWidth<=n.clientWidth'),width
  if width in [390,1440]:page.screenshot(path=str(out/f'lab-editor-{width}.png'))
  page.locator('#save-entry').click();lab=page.locator('.personal-entry[data-type="lab"]');expect(lab).to_have_count(1);expect(lab).to_contain_text('Check reproducibility privately.');expect(lab.locator('ol').first).to_have_attribute('type','a');expect(lab.locator('ol').first).to_have_attribute('start','3')
  page.get_by_label('Search your entries',exact=True).fill('EXP-042');expect(page.locator('.personal-entry')).to_have_count(1);page.get_by_label('Search your entries',exact=True).fill('')
  lab.get_by_role('button',name='Edit',exact=True).click();expect(page.get_by_label('Objective',exact=True)).to_have_value('Check reproducibility privately.');expect(page.locator('#entry-rich-body ol ol')).to_have_count(1);page.locator('#close-editor').click()
  page.get_by_role('button',name='Write thoughts',exact=True).click();expect(page.locator('#entry-dialog')).to_have_attribute('data-mode','journal');expect(page.locator('#writing-toolbar')).to_be_hidden();expect(page.locator('#lab-fields')).to_be_hidden();expect(page.locator('#entry-mood-field')).to_be_visible();assert page.locator('#entry-dialog').evaluate('(n)=>getComputedStyle(n).backgroundColor')=='rgb(252, 251, 247)'
  page.get_by_label('Title',exact=True).fill('A quiet moment');thoughts=page.get_by_label('Your thoughts',exact=True);thoughts.fill('A private reflection.');page.get_by_role('button',name='Formatting',exact=True).click();page.get_by_role('button',name='Bulleted list',exact=True).click();page.keyboard.press('End');page.keyboard.press('Enter');page.keyboard.type('Something I appreciated');expect(thoughts.locator('ul>li')).to_have_count(2)
  if width in [390,1440]:page.screenshot(path=str(out/f'thoughts-editor-{width}.png'))
  page.locator('#save-entry').click();expect(page.locator('[data-type="journal"] ul>li')).to_have_count(2)
  page.get_by_role('button',name='＋ Task',exact=True).click();expect(page.locator('#entry-dialog')).to_have_attribute('data-mode','task');expect(page.locator('#writing-toolbar')).to_be_visible();expect(page.locator('#entry-mood-field')).to_be_hidden();page.get_by_label('Title',exact=True).fill('Plan the next run');page.get_by_label('Steps & notes',exact=True).fill('Keep one clear next action.');page.locator('#save-entry').click();expect(page.locator('[data-type="task"] input[type="checkbox"]')).to_have_count(1)
  # Existing encrypted plain-text entries remain readable and editable without losing their body.
  identity=str(uuid.uuid4());text='Legacy entry\n\nKeep the old lines intact.'
  date=page.locator('#calendar-days [aria-pressed="true"]').get_attribute('data-day')
  payload=page.evaluate('''async(args)=>{const key=await RLKPersonalCrypto.unlockVault(args.pass,args.vault,args.owner);return RLKPersonalCrypto.seal(key,{v:1,type:'journal',date:args.date,title:'An existing note',body:args.text},`rlk:v1:entry:${args.owner}:${args.vault.id}:${args.id}`)}''',{'pass':password,'vault':state['vault'],'owner':owner,'date':date,'text':text,'id':identity})
  now=datetime.datetime.now(datetime.timezone.utc).isoformat();state['entries'][identity]={'id':identity,'owner_id':owner,'vault_id':state['vault']['id'],'version':1,'payload':payload,'created_at':now,'updated_at':now}
  page.locator('#refresh-entries').click();old=page.locator('.personal-entry').filter(has=page.get_by_role('heading',name='An existing note',exact=True));expect(old).to_contain_text(text);old.get_by_role('button',name='Edit',exact=True).click()
  assert page.locator('#entry-body').input_value()==text
  page.locator('#save-entry').click();expect(old).to_contain_text('Keep the old lines intact.')
  # A mode switch retains the writing, and clipboard HTML is inserted only as plain text.
  page.get_by_role('button',name='Write thoughts',exact=True).click();page.get_by_label('Your thoughts',exact=True).fill('Unsaved private writing 762a');page.get_by_label('Entry',exact=True).select_option('lab');expect(page.get_by_label('Procedure & observations',exact=True)).to_contain_text('Unsaved private writing 762a');page.get_by_label('Entry',exact=True).select_option('journal')
  page.locator('#entry-rich-body').evaluate('''n=>{n.focus();const data=new DataTransfer();data.setData('text/html','<img src="https://invalid.test/leak" onerror="alert(1)">');data.setData('text/plain','Plain pasted words');n.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));}''');assert page.locator('#entry-rich-body img').count()==0
  page.clock.fast_forward(16*60*1000);expect(page.locator('#private-workspace')).to_be_hidden();assert page.locator('#entry-rich-body').text_content()=='';assert page.locator('#lab-objective').input_value()=='';assert page.locator('#entry-body').input_value()==''
  page.get_by_label('Journal passphrase',exact=True).fill(password);page.get_by_role('button',name='Unlock journal',exact=True).click();expect(page.locator('.personal-entry[data-type="lab"] ol')).to_have_count(2)
  page.get_by_role('button',name='Write thoughts',exact=True).click();page.locator('#entry-rich-body').click();page.keyboard.press('Control+z');assert 'Unsaved private writing' not in page.locator('#entry-rich-body').text_content();page.locator('#close-editor').click()
  network=b''.join(state['network']);assert not any(value.encode()in network for value in ['EXP-042-private','Specimen A private','Prepare sample','Check reproducibility privately.','A private reflection.'])
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  print('PASS',width,'lab notebook fields; Enter numbering; nested lists; numbering style/start; bold; encrypted persistence; calm thoughts; task mode; legacy notes; paste safety; lock and undo clearing',flush=True);page.close()
 browser.close();assert not errors,errors
