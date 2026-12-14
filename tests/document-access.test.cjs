const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const source = stripTypeScriptTypes(fs.readFileSync('supabase/functions/document-access/index.ts','utf8'));
function setup(options = {}) {
 let handler; const calls = [];
 let clock = Date.now();
 class ServerDate extends Date { static now() { return clock; } }
 const project = 'https://example.supabase.co';
 const fetch = async (url, init = {}) => {
  calls.push({url,init});
  let body;
  if (url.endsWith('/auth/v1/user')) return Response.json(options.user || {id:'reader-id',email:'reader@example.test',email_confirmed_at:'2026-01-01'}, {status:options.authStatus || 200});
  if (url.includes('/library_owners?')) body = options.owner ? [{user_id:'reader-id'}] : [];
  else if (url.includes('/document_requests?')) body = options.approved === false ? [] : [{expires_at:new Date(clock+(options.remaining ?? 3600000)).toISOString()}];
  else if (url.includes('/document_catalog?')) body = options.unpublished ? [] : [{id:'masters-thesis'}];
  else if (url.includes('/document_files?')) { clock += options.advanceOnFile || 0; body = options.noFile ? [] : [{storage_path:'masters-thesis/private-file.pdf'}]; }
  else if (url.includes('/storage/v1/object/sign/')) body = {signedURL:'/object/sign/research-documents/masters-thesis/private-file.pdf?token=test'};
  else throw new Error('Unexpected URL '+url);
  return Response.json(body);
 };
 const env = {SUPABASE_URL:project,SUPABASE_ANON_KEY:'public-test-key',SUPABASE_SERVICE_ROLE_KEY:'server-test-key'};
 vm.runInNewContext(source,{Deno:{env:{get:k=>env[k]},serve:h=>{handler=h}},fetch,Response,Date:ServerDate,JSON,Math,Number,Error,encodeURIComponent});
 const request = (body={documentId:'masters-thesis'}, overrides={}) => handler(new Request(project+'/functions/v1/document-access', {method:'POST',headers:{Origin:'https://rlk.com.np',Authorization:'Bearer verified-test-token',...overrides.headers},body:JSON.stringify(body),...overrides}));
 return {request,calls};
}
test('unauthenticated, invalid and unconfirmed identities cannot obtain links',async()=>{
 const a=setup(); assert.equal((await a.request({}, {headers:{Origin:'https://rlk.com.np'}})).status,401);
 assert.equal((await setup({authStatus:401}).request()).status,401);
 assert.equal((await setup({user:{id:'reader-id',email:'reader@example.test'}}).request()).status,401);
});
test('pending, revoked, expired and unpublished access is denied',async()=>{
 for(const opts of [{approved:false},{remaining:-1000},{remaining:500},{unpublished:true}]) {
  const a=setup(opts); assert.equal((await a.request()).status,403); assert.ok(!a.calls.some(c=>c.url.includes('/storage/v1/')));
 }
});
test('links use the verified identity and expire within the remaining grant',async()=>{
 const a=setup({remaining:4500}); const r=await a.request({documentId:'masters-thesis',userId:'forged-owner',email:'owner@example.test'});assert.equal(r.status,200);const data=await r.json();assert.ok(data.expiresIn>=1&&data.expiresIn<=4);assert.ok(data.url.startsWith('https://example.supabase.co/storage/v1/object/sign/'));
 assert.ok(a.calls.some(c=>c.url.includes('user_id=eq.reader-id')));assert.ok(!a.calls.some(c=>c.url.includes('forged-owner')));
 const signing=a.calls.find(c=>c.url.includes('/storage/v1/object/sign/'));assert.equal(JSON.parse(signing.init.body).expiresIn,data.expiresIn);assert.equal(r.headers.get('Cache-Control'),'no-store');
});
test('ordinary approved access is capped at 60 seconds; owners still authenticate',async()=>{
 assert.equal((await (await setup().request()).json()).expiresIn,60);
 const a=setup({owner:true,approved:false});assert.equal((await a.request()).status,200);assert.ok(a.calls.some(c=>c.url.endsWith('/auth/v1/user')));assert.ok(!a.calls.some(c=>c.url.includes('/document_requests?')));
});
test('invalid identifiers, foreign origins and missing PDFs fail closed',async()=>{
 assert.equal((await setup().request({documentId:'../other-bucket/file'})).status,400);
 assert.equal((await setup().request({}, {headers:{Origin:'https://foreign.example',Authorization:'Bearer x'}})).status,403);
 assert.equal((await setup({noFile:true}).request()).status,404);
});
test('a grant expiring during database lookups cannot issue a new link',async()=>{
 const a=setup({remaining:1500,advanceOnFile:2000});assert.equal((await a.request()).status,403);assert.ok(!a.calls.some(c=>c.url.includes('/storage/v1/')));
});
