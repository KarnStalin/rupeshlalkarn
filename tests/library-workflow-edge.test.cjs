const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const {stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/library-workflow/index.ts','utf8').replace(/^import .*?;\n/,''));
async function setup(options={}){
 const utils=await import('../supabase/functions/library-workflow/utils.ts');let handler;const calls=[];
 const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only',SUPABASE_ANON_KEY:'public',LIBRARY_OWNER_EMAIL:'owner@example.test',LIBRARY_LINK_KEY:'a'.repeat(64),LIBRARY_MAIL_WORKER_TOKEN:'worker',LIBRARY_RATE_SALT:'salt',RESEND_API_KEY:options.invalidMail?'short-token':'re_'+ 'test'.repeat(8)};
 const fetch=async(url,init={})=>{
  calls.push({url,init});let data=[];
  if(url.endsWith('/auth/v1/user'))return Response.json({id:'actual-user',email:'user@example.test',email_confirmed_at:'2026-01-01'});
  if(url.includes('library_owners?'))data=options.owner?[{user_id:'actual-user'}]:[];
  else if(url.includes('reading_grants?'))data=options.missing?[]:[{request_id:'request-id',document_id:'masters-thesis',expires_at:new Date(Date.now()+(options.expiry??3600000)).toISOString(),recipient_email:'reader@example.test'}];
  else if(url.includes('reading_requests?'))data=options.revoked?[]:[{expires_at:new Date(Date.now()+3600000).toISOString()}];
  else if(url.includes('document_catalog?'))data=options.unpublished?[]:[{id:'masters-thesis',title:'Thesis'}];
  else if(url.includes('document_files?'))data=options.noFile?[]:[{storage_path:'masters-thesis/private.pdf'}];
  else if(url.includes('storage/v1/object/authenticated/'))return new Response('%PDF-test',{status:init.headers.Range?206:200,headers:{'Content-Length':'9','Content-Range':'bytes 0-8/100'}});
  else if(url.includes('rpc/submit_reading_request'))data='request-id';
  else if(url.includes('rpc/claim_reading_mail'))data=[];
  else throw Error('Unexpected call');
  return Response.json(data);
 };
 vm.runInNewContext(source,{...utils,Deno:{env:{get:k=>env[k]},serve:h=>handler=h},crypto,fetch,Request,Response,Headers,URL,Date,JSON,Math,Number,String,Error,encodeURIComponent});
 const invoke=(body,extra={})=>handler(new Request('https://example.supabase.co/functions/v1/library-workflow'+(extra.content?'/content':''),{method:extra.content?'GET':'POST',headers:{Origin:'https://rlk.com.np',...extra.headers},body:extra.content?undefined:JSON.stringify(body)}));
 return {invoke,calls};
}
test('guest form submits without Auth and does not disclose request records',async()=>{const a=await setup();const r=await a.invoke({action:'request',documentId:'masters-thesis',email:'reader@example.test',name:'Reader',purpose:'Academic research reading.'});assert.equal(r.status,202);assert.ok(!a.calls.some(x=>x.url.includes('/auth/')));assert.deepEqual(Object.keys(await r.json()),['message']);});
test('manifest never discloses storage paths; revoked, expired and missing grants fail',async()=>{
 const a=await setup();let r=await a.invoke({action:'manifest',token:'x'.repeat(43)});assert.equal(r.status,200);assert.equal(JSON.stringify(await r.json()).includes('private.pdf'),false);
 for(const opts of [{missing:true},{expiry:-1},{revoked:true},{unpublished:true},{noFile:true}])assert.ok((await (await setup(opts)).invoke({action:'manifest',token:'x'.repeat(43)})).status>=400);
});
test('content checks grants, proxies ranges server-side and never returns signed URLs',async()=>{
 const a=await setup();const r=await a.invoke(null,{content:true,headers:{'X-Reading-Token':'x'.repeat(43),Range:'bytes=0-8'}});assert.equal(r.status,206);assert.equal(await r.text(),'%PDF-test');assert.match(r.headers.get('Cache-Control'),/no-store/);assert.equal(a.calls.find(x=>x.url.includes('/storage/')).init.headers.Range,'bytes=0-8');
 assert.ok(!(await (await setup({revoked:true})).invoke(null,{content:true,headers:{'X-Reading-Token':'x'.repeat(43)}})).ok);
 assert.equal((await a.invoke(null,{content:true,headers:{'X-Reading-Token':'x'.repeat(43),Range:'bytes=0-2,8-9'}})).status,416);
});
test('owner actions require verified actual owner; forged IDs and foreign origins fail',async()=>{
 const a=await setup();assert.equal((await a.invoke({action:'review',ownerId:'forged'})).status,401);
 assert.equal((await a.invoke({action:'preview',documentId:'masters-thesis',ownerId:'forged'},{headers:{Authorization:'Bearer user'}})).status,403);
 assert.equal((await a.invoke({action:'manifest'},{headers:{Origin:'https://evil.test'}})).status,403);
});

test('a malformed email secret fails requests clearly before accepting data',async()=>{const a=await setup({invalidMail:true});assert.equal((await a.invoke({action:'request',documentId:'masters-thesis',email:'reader@example.test',name:'Reader',purpose:'Academic research reading.'})).status,503);assert.ok(!a.calls.some(x=>x.url.includes('submit_reading_request')));});
