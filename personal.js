/* Owner authentication plus an in-memory encrypted personal journal. */
(() => {
 'use strict';
 if(!document.body.classList.contains('personal-page'))return;
 const $=s=>document.querySelector(s),crypt=window.RLKPersonalCrypto,rich=window.RLKPersonalEditor,config=window.RLK_DOCUMENT_LIBRARY||{};
 const sessionKey='rlk-personal-session-v1',idleMs=15*60*1000,photoLimit=20*1024*1024;
 let session=null,user=null,settings=null,key=null,entries=new Map(),selectedDay=localDay(new Date()),month=selectedDay.slice(0,7),filter='all',epoch=0,lastActivity=Date.now(),refreshing=null,loginEmail='',editorVersion=null,dirty=false,currentPhoto=null;
 const controllers=new Set(),urls=new Set(),channel=typeof BroadcastChannel==='function'?new BroadcastChannel('rlk-personal-lock-v1'):null;
 const editor=rich?.create({host:$('#entry-rich-body'),toolbar:$('#writing-toolbar'),legacy:$('#entry-body'),onChange:error=>{dirty=true;message(error||'',Boolean(error),'#editor-message');}});
 const allowedTypes=['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif'];
 const project=(config.supabaseUrl||'').replace(/\/$/,'');
 function localDay(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
 function dateObject(date){const [y,m,d]=date.split('-').map(Number);return new Date(y,m-1,d,12);}
 function validDay(date){return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>='1900-01-01'&&date<='2200-12-31'&&localDay(dateObject(date))===date;}
 const displayDay=date=>dateObject(date).toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
 const bytesLabel=n=>n<1024*1024?`${Math.max(1,Math.round(n/1024))} KB`:`${(n/(1024*1024)).toFixed(1)} MB`;
 function node(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
 function message(text='',error=false,target='#personal-notice'){const n=$(target);n.textContent=text;n.dataset.error=String(error);}
 function saveSession(value){session=value;try{if(value)sessionStorage.setItem(sessionKey,JSON.stringify(value));else sessionStorage.removeItem(sessionKey);}catch{}}
 function assertUnlocked(generation=epoch){if(!key||!user||generation!==epoch)throw new Error('Your journal is locked. Unlock it to continue.');}
 function context(type,id){return `rlk:v1:${type}:${user.id}:${settings.id}:${id}`;}
 async function request(path,{json,body,headers={},auth=true,binary=false,...options}={}){
  if(auth){await ensureSession();headers.Authorization=`Bearer ${session.token}`;}
  headers.apikey=config.publishableKey;
  if(json!==undefined){headers['Content-Type']='application/json';body=JSON.stringify(json);}
  const controller=new AbortController();controllers.add(controller);
  try{
   const response=await fetch(project+path,{...options,body,headers,signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});
   if(!response.ok){
    if(response.status===401){expireSession();throw new Error('Your sign-in has expired. Please sign in again.');}
    if(response.status===403){expireSession();throw new Error('Owner access is required for this workspace.');}
    if(response.status===429)throw new Error('Please wait a moment before trying again.');
    if(response.status===413||response.status===507)throw new Error('Storage is full or this file exceeds the upload limit.');
    let result;try{result=await response.json();}catch{}
    throw new Error(typeof result?.message==='string'?result.message.slice(0,180):'The request could not be completed. Please try again.');
   }
   if(binary)return response.arrayBuffer();
   if(response.status===204)return null;
   const text=await response.text();return text?JSON.parse(text):null;
  }finally{controllers.delete(controller);}
 }
 function sessionFrom(result){
  if(!result.access_token||!result.user?.id||!result.user?.email||!result.expires_in)throw new Error('Sign-in could not be verified.');
  return {token:result.access_token,email:result.user.email,userId:result.user.id,refreshToken:result.refresh_token,expiresAt:Date.now()+result.expires_in*1000};
 }
 async function ensureSession(){
  if(!session)throw new Error('Please sign in first.');
  if(session.expiresAt>Date.now()+60000)return;
  if(!session.refreshToken){if(session.expiresAt>Date.now())return;expireSession();throw new Error('Your sign-in has expired. Please sign in again.');}
  if(!refreshing)refreshing=request('/auth/v1/token?grant_type=refresh_token',{method:'POST',auth:false,json:{refresh_token:session.refreshToken}}).then(result=>saveSession(sessionFrom(result))).catch(error=>{expireSession();throw error;}).finally(()=>{refreshing=null;});
  await refreshing;
 }
 async function busy(button,action,target='#personal-notice'){
  button.disabled=true;
  const close=target==='#photo-message'?$('#close-photos'):target==='#editor-message'?$('#close-editor'):null;if(close)close.disabled=true;
  try{await action();}catch(error){if(error.name!=='AbortError')message(error.message||'Please try again.',true,target);}
  finally{button.disabled=false;if(close)close.disabled=false;}
 }
 function renderGate(){
  $('#auth-panel').hidden=Boolean(user);$('#code-form').hidden=true;$('#email-form').hidden=false;
  $('#account-actions').hidden=!user;$('#account-email').textContent=user?.email||'';
  $('#vault-panel').hidden=!user||Boolean(key);$('#private-workspace').hidden=!key;$('#lock-vault').hidden=!key;
  if(user&&!key){
   const creating=!settings;$('#vault-title').textContent=creating?'Create your private journal':'Unlock your journal';
   $('#vault-explanation').textContent=creating?'Choose a separate passphrase of at least 12 characters. It protects your tasks, thoughts, dates, and photos before they are uploaded.':'Your separate journal passphrase unlocks your entries and photos on this device.';
   $('#unlock-vault').textContent=creating?'Create encrypted journal':'Unlock journal';
   $('#confirm-passphrase-field').hidden=!creating;$('#vault-confirm').required=creating;
   $('#vault-passphrase').autocomplete=creating?'new-password':'current-password';
  }
 }
 function clearPrivate(){
  epoch++;key=null;entries.clear();currentPhoto=null;dirty=false;editorVersion=null;
  controllers.forEach(c=>c.abort());controllers.clear();urls.forEach(url=>URL.revokeObjectURL(url));urls.clear();
  for(const id of ['entry-dialog','photos-dialog','photo-viewer'])if($('#'+id).open)$('#'+id).close();
  for(const id of ['entry-form','photos-form','vault-form'])$('#'+id).reset();
  editor?.clear();
  for(const id of ['entry-list','calendar-days','photo-display'])$('#'+id).replaceChildren();
  for(const id of ['selected-date','day-summary','calendar-month','storage-summary','photo-viewer-title','photo-viewer-caption','editor-message','photo-message'])$('#'+id).textContent='';
  $('#entry-search').value='';$('#save-original').removeAttribute('href');$('#save-original').removeAttribute('download');
  selectedDay=localDay(new Date());month=selectedDay.slice(0,7);filter='all';
 }
 function lock(text='Journal locked.',broadcast=true){clearPrivate();renderGate();message(text);if(broadcast)channel?.postMessage({type:'lock'});}
 function expireSession(){clearPrivate();saveSession(null);user=null;settings=null;renderGate();channel?.postMessage({type:'logout'});}
 async function authorize(){
  const generation=++epoch;
  const identity=await request('/auth/v1/user');
  const owner=await request('/rest/v1/rpc/is_library_owner',{method:'POST',json:{}});
  if(generation!==epoch)return;
  if(!identity?.id||owner!==true){saveSession(null);user=null;settings=null;renderGate();throw new Error('This account does not have owner access.');}
  user=identity;saveSession({...session,email:user.email,userId:user.id});
  const rows=await request('/rest/v1/personal_vaults?select=*&owner_id=eq.'+encodeURIComponent(user.id));
  if(generation!==epoch)return;
  settings=rows[0]||null;renderGate();message('');$('#vault-passphrase').focus();
 }
 function validateEntry(data){
  if(!data||data.v!==1||!['task','lab','journal','photo'].includes(data.type)||!validDay(data.date)||typeof data.title!=='string'||data.title.length>180||typeof data.body!=='string'||data.body.length>20000)throw new Error('Invalid journal entry.');
  if(data.document!==undefined){data.document=rich.normalize(data.document);if(rich.plain(data.document)!==data.body)throw new Error('The formatted text does not match this entry.');}
  if(data.lab!==undefined){for(const [name,limit]of [['reference',180],['sample',300],['objective',4000],['results',6000]])if(typeof data.lab?.[name]!=='string'||data.lab[name].length>limit)throw new Error('Invalid lab notebook details.');}
  if(new TextEncoder().encode(JSON.stringify(data)).length>185000)throw new Error('This entry is too large. Split it into smaller notes.');
  if(data.mood!==undefined&&(typeof data.mood!=='string'||data.mood.length>80))throw new Error('Invalid journal mood.');
  if(data.completed!==undefined&&typeof data.completed!=='boolean')throw new Error('Invalid task state.');
  if(data.type==='photo'&&(!data.photo||!allowedTypes.includes(data.photo.mime)||typeof data.photo.name!=='string'||data.photo.name.length>255||!Number.isFinite(data.photo.size)||data.photo.size>photoLimit))throw new Error('Invalid photo entry.');
  return data;
 }
 async function loadEntries(){
  const generation=epoch;assertUnlocked(generation);const loaded=new Map();let failed=0,offset=0;
  while(true){
   const rows=await request(`/rest/v1/personal_entries?select=*&order=created_at.asc,id.asc&limit=500&offset=${offset}`);assertUnlocked(generation);
   for(const row of rows){
    try{const data=validateEntry(await crypt.open(key,row.payload,context('entry',row.id)));assertUnlocked(generation);loaded.set(row.id,{row,data});}
    catch(error){assertUnlocked(generation);failed++;}
   }
   if(rows.length<500)break;offset+=rows.length;
  }
  assertUnlocked(generation);entries=loaded;render();
  cleanupFiles(generation).catch(()=>{});
  message(failed?`${failed} encrypted ${failed===1?'entry could':'entries could'} not be opened. Those records have not been changed.`:'',Boolean(failed));
 }
 async function writeEntry(data,existing=null,id=crypto.randomUUID()){
  const generation=epoch;assertUnlocked(generation);validateEntry(data);
  const payload=await crypt.seal(key,data,context('entry',id));assertUnlocked(generation);
  const rows=await request(existing?`/rest/v1/personal_entries?id=eq.${id}&updated_at=eq.${encodeURIComponent(existing.updated_at)}`:'/rest/v1/personal_entries',{
   method:existing?'PATCH':'POST',headers:{Prefer:'return=representation'},json:existing?{payload}:{id,owner_id:user.id,vault_id:settings.id,version:1,payload}
  });
  assertUnlocked(generation);
  if(!rows?.length)throw new Error('This entry changed in another window. Refresh before editing it again.');
  entries.set(id,{row:rows[0],data});render();return rows[0];
 }
 function renderCalendar(){
  const first=dateObject(month+'-01'),start=new Date(first);start.setDate(1-(first.getDay()+6)%7);
  $('#calendar-month').textContent=first.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  const dates=new Map();for(const {data}of entries.values())dates.set(data.date,(dates.get(data.date)||0)+1);
  const fragment=document.createDocumentFragment(),today=localDay(new Date());
  for(let index=0;index<42;index++){
   const date=new Date(start);date.setDate(start.getDate()+index);const value=localDay(date),button=node('button',String(date.getDate()));button.type='button';button.dataset.day=value;
   button.setAttribute('aria-label',displayDay(value)+(dates.has(value)?`, ${dates.get(value)} entries`:''));button.setAttribute('aria-pressed',String(value===selectedDay));button.tabIndex=value===selectedDay?0:-1;
   if(value===today)button.dataset.today='';if(!value.startsWith(month))button.dataset.outside='';if(dates.has(value))button.dataset.entries='';
   button.addEventListener('click',()=>selectDay(value));fragment.appendChild(button);
  }
  $('#calendar-days').replaceChildren(fragment);
 }
 function selectDay(value){if(!validDay(value))return;selectedDay=value;month=value.slice(0,7);$('#entry-search').value='';render();}
 function render(){
  assertUnlocked();renderCalendar();
  const query=$('#entry-search').value.trim().toLocaleLowerCase();
  const dayEntries=[...entries.values()].filter(e=>e.data.date===selectedDay),counts={task:0,lab:0,journal:0,photo:0};dayEntries.forEach(e=>counts[e.data.type]++);
  $('#day-kicker').textContent=query?'Across your journal':'Your day';$('#selected-date').textContent=query?'Search results':displayDay(selectedDay);
  let visible=[...entries.values()].filter(({data})=>(query?`${data.title}\n${data.body}\n${data.date}\n${data.lab?Object.values(data.lab).join(" "):""}`.toLocaleLowerCase().includes(query):data.date===selectedDay)&&(filter==='all'||data.type===filter));
  visible.sort((a,b)=>b.data.date.localeCompare(a.data.date)||a.row.created_at.localeCompare(b.row.created_at));
  $('#day-summary').textContent=query?`${visible.length} ${visible.length===1?'entry':'entries'} found`:`${counts.task} ${counts.task===1?'task':'tasks'} · ${counts.lab} lab notes · ${counts.journal} thoughts · ${counts.photo} ${counts.photo===1?'photo':'photos'}`;
  document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
  const root=$('#entry-list');root.replaceChildren();
  if(!visible.length){const empty=node('div',undefined,'personal-empty');empty.append(node('h3',query?'No matching entries':'A little space for your day'),node('p',query?'Try another word or date.':'Add a task, write a thought, or save a photo.'));root.appendChild(empty);}
  for(const item of visible.slice(0,200))root.appendChild(entryCard(item,Boolean(query)));
  if(visible.length>200)root.appendChild(node('p','Showing 200 results. Narrow your search to find more.','personal-muted'));
  const photos=[...entries.values()].filter(e=>e.data.type==='photo');$('#storage-summary').textContent=`${photos.length} private ${photos.length===1?'photo':'photos'} · ${bytesLabel(photos.reduce((sum,e)=>sum+e.data.photo.size+29,0))}`;
 }
 function button(label,action){const b=node('button',label,'library-secondary');b.type='button';b.addEventListener('click',()=>busy(b,action));return b;}
 function entryCard(item,searching){
  const {row,data}=item,card=node('article',undefined,'personal-entry');card.dataset.type=data.type;card.dataset.completed=String(Boolean(data.completed));
  card.appendChild(node('p',`${data.type==='photo'?'Photo':data.type==='task'?'Task':data.type==='lab'?'Lab notebook':'Thoughts'}${searching?' · '+displayDay(data.date):''}`,'entry-kind'));
  if(data.type==='task'){
   const label=node('label',undefined,'personal-task-label'),check=document.createElement('input');check.type='checkbox';check.checked=Boolean(data.completed);check.setAttribute('aria-label',`Mark ${data.title} ${data.completed?'incomplete':'complete'}`);
   check.addEventListener('change',()=>busy(check,async()=>{try{await writeEntry({...data,completed:check.checked},row,row.id);}catch(error){check.checked=Boolean(data.completed);throw error;}}));
   label.append(check,node('span',data.title,'task-title'));card.appendChild(label);
  }else card.appendChild(node('h3',data.title));
  if(data.lab&&Object.values(data.lab).some(Boolean)){
   const details=node('div',undefined,'entry-lab-details');
   for(const [label,value]of [['Reference',data.lab.reference],['Sample / setup',data.lab.sample],['Objective',data.lab.objective]])if(value){const field=node('div');field.append(node('span',label,'entry-lab-label'),node('p',value));details.appendChild(field);}card.appendChild(details);
  }
  if(data.body){
   if(data.type==='lab')card.appendChild(node('p','Procedure & observations','entry-lab-label'));
   const body=node(data.document?'div':'p',data.document?undefined:data.body,'entry-body'+(data.document?' entry-richtext':''));
   if(data.document)body.appendChild(rich.render(data.document));card.appendChild(body);
  }
  if(data.lab?.results){const results=node('div',undefined,'entry-lab-results');results.append(node('span','Results & next steps','entry-lab-label'),node('p',data.lab.results));card.appendChild(results);}
  if(data.type==='journal'&&data.mood)card.appendChild(node('p',`Feeling ${data.mood.toLocaleLowerCase()}`,'entry-mood'));
  if(data.type==='photo')card.appendChild(node('p',`${data.photo.name} · ${bytesLabel(data.photo.size)}`,'personal-muted'));
  const actions=node('div',undefined,'personal-actions');
  if(data.type==='photo')actions.appendChild(button('View photo',()=>viewPhoto(item)));
  actions.append(button('Edit',async()=>openEditor(data.type,item)),button('Delete',async()=>deleteEntry(item)));card.appendChild(actions);return card;
 }
 function openEditor(type,item=null){
  assertUnlocked();$('#entry-form').reset();$('#entry-type').querySelector('option[value="photo"]')?.remove();
  if(type==='photo'){const option=node('option','Photo');option.value='photo';$('#entry-type').appendChild(option);}
  $('#entry-type').value=type;$('#entry-type').disabled=type==='photo';$('#entry-id').value=item?.row.id||'';editorVersion=item?.row||null;
  $('#editor-title').textContent=item?'Edit entry':type==='task'?'New task':'Write journal';$('#entry-date').value=item?.data.date||selectedDay;
  $('#entry-title').value=item?.data.title||'';editor.reset(item?.data.document||null,item?.data.body||'');
  for(const name of ['reference','sample','objective','results'])$('#lab-'+name).value=item?.data.lab?.[name]||'';$('#entry-mood').value=item?.data.mood||'';
  setEditorType();message('',false,'#editor-message');dirty=false;$('#entry-dialog').showModal();$('#entry-title').focus();
 }
 function setEditorType(){
  const type=$('#entry-type').value,editing=Boolean($('#entry-id').value),modes={
   task:{label:'Task planning',symbol:'✓',title:editing?'Edit task':'Plan your work',description:'Keep the next action clear and practical.',body:'Steps & notes',hint:'Use numbered steps or bullets to break the work down.',placeholder:'What needs to happen? Add the steps here…',titleHint:'e.g. Prepare samples for the next experiment',save:'Save task'},
   lab:{label:'Lab notebook',symbol:'01',title:editing?'Edit lab record':'Record your experiment',description:'A clear record of your objective, procedure, observations, and outcomes.',body:'Procedure & observations',hint:'Enter continues a list. Tab indents a step; Shift+Tab moves it back.',placeholder:'Record each step, measurement, and observation…',titleHint:'Experiment or investigation title',save:'Save lab record'},
   journal:{label:'Personal thoughts',symbol:'○',title:editing?'Your reflection':'Space for your thoughts',description:'Take your time. This space is yours.',body:'Your thoughts',hint:'No need to make it perfect. Start wherever you are.',placeholder:'What is on your mind today?…',titleHint:'Give this moment a title',save:'Save thoughts'},
   photo:{label:'Photo memory',symbol:'◇',title:'Edit photo memory',description:'Keep a few words with the moment.',body:'Caption or memory',hint:'Your original photo stays with this entry.',placeholder:'A few words about this moment…',titleHint:'Photo title',save:'Save memory'}
  },mode=modes[type]||modes.journal;
  $('#entry-dialog').dataset.mode=type;$('#editor-mode-label').textContent=mode.label;$('#editor-symbol').textContent=mode.symbol;$('#editor-title').textContent=mode.title;$('#editor-description').textContent=mode.description;
  $('#entry-body-label').textContent=mode.body;$('#writing-hint').textContent=mode.hint;$('#entry-rich-body').dataset.placeholder=mode.placeholder;$('#entry-title').placeholder=mode.titleHint;$('#save-entry').textContent=mode.save;
  $('#entry-date-label').textContent=type==='task'?'Due date':type==='lab'?'Experiment date':'Date';
  $('#entry-mood-field').hidden=type!=='journal';$('#lab-fields').hidden=type!=='lab';$('#lab-results-field').hidden=type!=='lab';
  $('#toggle-writing-tools').hidden=!['journal','photo'].includes(type);$('#toggle-writing-tools').setAttribute('aria-expanded','false');$('#writing-toolbar').hidden=['journal','photo'].includes(type);
 }
 $('#toggle-writing-tools').addEventListener('click',()=>{const open=$('#writing-toolbar').hidden;$('#writing-toolbar').hidden=!open;$('#toggle-writing-tools').setAttribute('aria-expanded',String(open));});
 async function deleteEntry({row,data}){
  assertUnlocked();if(!confirm('Delete this private entry? This cannot be undone.'))return;
  const generation=epoch;
  const deleted=await request(`/rest/v1/personal_entries?id=eq.${row.id}&updated_at=eq.${encodeURIComponent(row.updated_at)}`,{method:'DELETE',headers:{Prefer:'return=representation'}});assertUnlocked(generation);
  if(!deleted?.length)throw new Error('This entry changed in another window. Refresh before deleting it.');
  entries.delete(row.id);render();
  try{await cleanupFiles(generation);}catch{if(generation===epoch){message('Entry deleted. Encrypted file cleanup will retry when you next unlock your journal.');return;}}
  message('Entry deleted.');
 }
 async function cleanupFiles(generation=epoch){
  assertUnlocked(generation);
  const queue=await request('/rest/v1/personal_file_deletions?select=owner_id,entry_id&limit=100&not_before=lte.'+encodeURIComponent(new Date().toISOString()));assertUnlocked(generation);
  for(const item of queue){
   const active=await request('/rest/v1/personal_entries?select=id&id=eq.'+item.entry_id);assertUnlocked(generation);
   if(!active.length){await request('/storage/v1/object/personal-vault',{method:'DELETE',json:{prefixes:[`${user.id}/${item.entry_id}.bin`]}});assertUnlocked(generation);}
   await request('/rest/v1/personal_file_deletions?entry_id=eq.'+item.entry_id,{method:'DELETE'});assertUnlocked(generation);
  }
 }
 async function viewPhoto({row,data}){
  const generation=epoch;assertUnlocked(generation);currentPhoto=row.id;
  $('#photo-viewer-title').textContent=data.title;$('#photo-viewer-caption').textContent=data.body;$('#photo-display').replaceChildren(node('p','Opening your encrypted photo…'));$('#save-original').hidden=true;$('#photo-viewer').showModal();
  try{
   const encrypted=await request(`/storage/v1/object/authenticated/personal-vault/${user.id}/${row.id}.bin`,{binary:true});assertUnlocked(generation);
   const plain=await crypt.openFile(key,encrypted,context('photo',row.id));assertUnlocked(generation);
   if(currentPhoto!==row.id||!$('#photo-viewer').open){plain.fill(0);return;}
   const url=URL.createObjectURL(new Blob([plain],{type:data.photo.mime}));plain.fill(0);urls.add(url);
   const image=document.createElement('img');image.alt=data.title;image.src=url;
   image.addEventListener('error',()=>{if(currentPhoto===row.id)$('#photo-display').replaceChildren(node('p','This photo format cannot be previewed in this browser. You can save the original below.'));});
   $('#photo-display').replaceChildren(image);$('#save-original').href=url;$('#save-original').download=data.photo.name.replace(/[\\/\u0000-\u001f]/g,'_');$('#save-original').hidden=false;
  }catch(error){if(generation===epoch&&$('#photo-viewer').open)$('#photo-display').replaceChildren(node('p',error.name==='AbortError'?'Photo closed.':'The photo could not be opened. Please try again.'));}
 }
 function closePhoto(){currentPhoto=null;$('#photo-viewer').close();$('#photo-display').replaceChildren();$('#photo-viewer-caption').textContent='';$('#photo-viewer-title').textContent='';$('#save-original').removeAttribute('href');urls.forEach(url=>URL.revokeObjectURL(url));urls.clear();}
 async function photoMime(file){
  const b=new Uint8Array(await file.slice(0,40).arrayBuffer()),ascii=(start,end)=>String.fromCharCode(...b.slice(start,end));
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  if(b[0]===137&&ascii(1,4)==='PNG'&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10)return 'image/png';
  if(['GIF87a','GIF89a'].includes(ascii(0,6)))return 'image/gif';
  if(ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP')return 'image/webp';
  if(ascii(4,8)==='ftyp'&&/heic|heix|hevc|hevx|mif1|msf1/.test(ascii(8,40)))return 'image/heic';
  throw new Error('Choose a JPEG, PNG, WebP, GIF, or HEIC photo.');
 }
 $('#email-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
  loginEmail=$('#login-email').value.trim();await request('/auth/v1/otp',{method:'POST',auth:false,json:{email:loginEmail,create_user:false}});
  $('#email-form').hidden=true;$('#code-form').hidden=false;$('#code-destination').textContent=`Enter the code sent to ${loginEmail}.`;message('Check your email for the sign-in code.');$('#login-code').focus();
 });});
 $('#change-email').addEventListener('click',()=>{$('#code-form').hidden=true;$('#email-form').hidden=false;$('#login-code').value='';$('#login-email').focus();});
 $('#code-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
  const result=await request('/auth/v1/verify',{method:'POST',auth:false,json:{email:loginEmail,token:$('#login-code').value.trim(),type:'email'}});
  $('#login-code').value='';saveSession(sessionFrom(result));await authorize();
 });});
 $('#vault-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
  if(!user)throw new Error('Please sign in first.');const generation=epoch,passphrase=$('#vault-passphrase').value;
  if(!settings&&passphrase!==$('#vault-confirm').value)throw new Error('The two journal passphrases do not match.');
  message(settings?'Unlocking your journal…':'Creating your encrypted journal…');
  let unlocked;
  try{
   if(settings)unlocked=await crypt.unlockVault(passphrase,settings,user.id);
   else{
    const result=await crypt.createVault(passphrase,user.id);if(generation!==epoch)return;
    try{await request('/rest/v1/personal_vaults',{method:'POST',json:result.settings});}
    catch(error){const rows=await request('/rest/v1/personal_vaults?select=*');if(rows.length){settings=rows[0];renderGate();throw new Error('A journal was created in another window. Unlock it with its existing passphrase.');}throw error;}
    settings=result.settings;unlocked=result.key;
   }
   if(generation!==epoch)return;key=unlocked;$('#vault-form').reset();lastActivity=Date.now();renderGate();await loadEntries();
  }finally{$('#vault-passphrase').value='';$('#vault-confirm').value='';}
 });});
 $('#lock-vault').addEventListener('click',()=>{if(dirty&&!confirm('Lock your journal and discard the unsaved entry?'))return;lock();});
 $('#sign-out').addEventListener('click',()=>busy($('#sign-out'),async()=>{
  if(dirty&&!confirm('Sign out and discard the unsaved entry?'))return;
  const token=session?.token;expireSession();message('Signed out. Your journal is locked.');
  if(token)try{await request('/auth/v1/logout?scope=local',{method:'POST',auth:false,headers:{Authorization:`Bearer ${token}`}});}catch{}
 }));
 $('#add-task').addEventListener('click',()=>openEditor('task'));$('#add-journal').addEventListener('click',()=>openEditor('journal'));$('#add-lab').addEventListener('click',()=>openEditor('lab'));
 $('#entry-type').addEventListener('change',setEditorType);$('#entry-form').addEventListener('input',()=>{dirty=true;});
 function closeEditor(){if($('#close-editor').disabled)return;if(dirty&&!confirm('Discard this unsaved entry?'))return;$('#entry-dialog').close();$('#entry-form').reset();editor.clear();dirty=false;}
 $('#close-editor').addEventListener('click',closeEditor);$('#entry-dialog').addEventListener('cancel',event=>{event.preventDefault();closeEditor();});
 $('#entry-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
  assertUnlocked();const id=$('#entry-id').value||crypto.randomUUID(),previous=entries.get(id),type=$('#entry-type').value;
  const document=editor.getDocument(),body=rich.plain(document);
  const data={...(previous?.data||{}),v:1,type,document,date:$('#entry-date').value,title:$('#entry-title').value.trim(),body,mood:$('#entry-mood').value,completed:Boolean(previous?.data.completed)};
  const lab=Object.fromEntries(['reference','sample','objective','results'].map(name=>[name,$('#lab-'+name).value]));
  if(type==='lab'||previous?.data.lab||Object.values(lab).some(Boolean))data.lab=lab;
  if(!data.title)throw new Error('Give this entry a title.');await writeEntry(data,editorVersion,id);selectedDay=data.date;month=data.date.slice(0,7);filter='all';$('#entry-search').value='';dirty=false;$('#entry-dialog').close();$('#entry-form').reset();editor.clear();render();message('Saved privately.');
 },'#editor-message');});
 $('#add-photos').addEventListener('click',()=>{assertUnlocked();$('#photos-form').reset();dirty=false;$('#photo-date').value=selectedDay;message('',false,'#photo-message');$('#photos-dialog').showModal();});
 function closePhotos(){if($('#close-photos').disabled)return;if(dirty&&!confirm('Discard the unsaved photo selection and caption?'))return;$('#photos-dialog').close();$('#photos-form').reset();dirty=false;}
 $('#close-photos').addEventListener('click',closePhotos);$('#photos-dialog').addEventListener('cancel',event=>{event.preventDefault();closePhotos();});$('#photos-form').addEventListener('input',()=>{dirty=true;});
 $('#photos-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
  const generation=epoch;assertUnlocked(generation);const files=[...$('#photo-files').files],date=$('#photo-date').value,caption=$('#photo-caption').value;
  if(!validDay(date)||files.length<1||files.length>10)throw new Error('Choose a date and between 1 and 10 photos.');
  let uploaded=0,duplicates=0;
  for(const file of files){
   assertUnlocked(generation);if(file.size>photoLimit)throw new Error('Each photo must be 20 MB or smaller.');
   const mime=await photoMime(file);assertUnlocked(generation);message(`Encrypting photo ${uploaded+duplicates+1} of ${files.length}…`,false,'#photo-message');
   const raw=new Uint8Array(await file.arrayBuffer());let encrypted,digest;
   try{digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),n=>n.toString(16).padStart(2,'0')).join('');assertUnlocked(generation);
    if([...entries.values()].some(e=>e.data.type==='photo'&&e.data.date===date&&e.data.photo.digest===digest)){duplicates++;continue;}
    const id=crypto.randomUUID(),path=`${user.id}/${id}.bin`;encrypted=await crypt.sealFile(key,raw,context('photo',id));assertUnlocked(generation);
    await request('/rest/v1/personal_file_deletions',{method:'POST',json:{owner_id:user.id,entry_id:id}});assertUnlocked(generation);
    await request('/storage/v1/object/personal-vault/'+path,{method:'POST',body:encrypted,headers:{'Content-Type':'application/octet-stream','x-upsert':'false'}});assertUnlocked(generation);
    try{await writeEntry({v:1,type:'photo',date,title:file.name.slice(0,180),body:caption,photo:{name:file.name.slice(0,255),mime,size:file.size,digest}},null,id);}
    catch(error){try{await request('/storage/v1/object/personal-vault',{method:'DELETE',json:{prefixes:[path]}});}catch{}throw error;}
    try{await request('/rest/v1/personal_file_deletions?entry_id=eq.'+id,{method:'DELETE'});}catch{}
    assertUnlocked(generation);uploaded++;
   }finally{raw.fill(0);encrypted?.fill(0);}
  }
  assertUnlocked(generation);selectedDay=date;month=date.slice(0,7);filter='all';dirty=false;$('#entry-search').value='';$('#photos-dialog').close();$('#photos-form').reset();render();message(`${uploaded} ${uploaded===1?'photo':'photos'} saved privately.${duplicates?` ${duplicates} already saved for this day.`:''}`);
 },'#photo-message');});
 $('#close-photo-viewer').addEventListener('click',closePhoto);$('#photo-viewer').addEventListener('cancel',event=>{event.preventDefault();closePhoto();});
 function shiftMonth(amount){const d=dateObject(month+'-01');d.setMonth(d.getMonth()+amount);const next=localDay(d).slice(0,7);if(next<'1900-01'||next>'2200-12')return;const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(Number(selectedDay.slice(8,10)),last));selectDay(localDay(d));}
 $('#previous-month').addEventListener('click',()=>shiftMonth(-1));$('#next-month').addEventListener('click',()=>shiftMonth(1));$('#today').addEventListener('click',()=>selectDay(localDay(new Date())));
 $('#calendar-days').addEventListener('keydown',event=>{
  const current=event.target.dataset.day;if(!current)return;const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
  if(!(event.key in offsets))return;event.preventDefault();const d=dateObject(current);d.setDate(d.getDate()+offsets[event.key]);const value=localDay(d);selectDay(value);document.querySelector(`[data-day="${value}"]`)?.focus();
 });
 document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{filter=button.dataset.filter;render();}));
 $('#entry-search').addEventListener('input',()=>{if(key)render();});$('#refresh-entries').addEventListener('click',event=>busy(event.currentTarget,loadEntries));
 for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>{lastActivity=Date.now();},{passive:true});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)document.body.dataset.vaultObscured='';else{if(key&&Date.now()-lastActivity>=idleMs)lock('Journal locked after inactivity.');delete document.body.dataset.vaultObscured;}});
 window.addEventListener('pagehide',()=>{if(key)lock('',false);});
 window.addEventListener('beforeunload',event=>{if(key&&dirty){event.preventDefault();event.returnValue='';}});
 channel?.addEventListener('message',event=>{if(event.data?.type==='logout'){expireSessionNoBroadcast();message('Signed out in another window.');}else if(event.data?.type==='lock'&&key)lock('Journal locked in another window.',false);});
 function expireSessionNoBroadcast(){clearPrivate();saveSession(null);user=null;settings=null;renderGate();}
 setInterval(()=>{if(key&&Date.now()-lastActivity>=idleMs)lock('Journal locked after inactivity.');if(user&&session?.expiresAt<=Date.now()&&!session.refreshToken){expireSession();message('Your sign-in expired. Sign in again to unlock your journal.');}},15000);
 async function start(){
  if(location.hostname.endsWith('.translate.goog'))return;
  if(window.top!==window.self){message('Open this personal dashboard directly at rlk.com.np.',true);return;}
  if(!crypt||!editor||!crypto.subtle||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(project)||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey||'')){message('The private dashboard is not connected yet. Please try again later.',true);return;}
  try{const stored=JSON.parse(sessionStorage.getItem(sessionKey));if(stored&&typeof stored.token==='string'&&Number.isFinite(stored.expiresAt))session=stored;}catch{}
  renderGate();message('');if(session)try{await authorize();}catch(error){message(error.message||'Please sign in again.',true);}
 }
 start();
})();
