const {test}=require('node:test'); const assert=require('node:assert/strict');
const path=require('node:path');
const utils=import(path.resolve(__dirname,'../supabase/functions/library-workflow/utils.ts'));
test('guest requests need no account, validate input and normalize email',async()=>{
 const {guestInput}=await utils;
 const body={documentId:'masters-thesis',email:' Reader@Example.test ',name:'Reader',purpose:'Independent academic reading.'};
 assert.equal(guestInput(body).email,'reader@example.test');
 for(const change of [{email:'bad'},{name:'x'},{purpose:'short'},{documentId:'../file'},{affiliation:'x'.repeat(181)}])assert.throws(()=>guestInput({...body,...change}));
});
test('capabilities are random, hashed and mail payloads authenticated/encrypted',async()=>{
 const {newReadingToken,sha256,seal,unseal}=await utils; const key='a'.repeat(64);
 const a=newReadingToken(),b=newReadingToken(); assert.match(a,/^[\w-]{43}$/);assert.notEqual(a,b);
 assert.match(await sha256(a),/^[a-f0-9]{64}$/);assert.notEqual(await sha256(a),a);
 const payload={email:'private@example.test',readingUrl:a};const cipher=await seal(payload,key);
 assert.equal(cipher.includes(a),false);assert.deepEqual(await unseal(cipher,key),payload);
 await assert.rejects(unseal(cipher,'b'.repeat(64)));
 const parts=cipher.split('.'); parts[1]=(parts[1][0]==='A'?'B':'A')+parts[1].slice(1);await assert.rejects(unseal(parts.join('.'),key));
});
test('notification emails escape supplied values and reject external reading URLs',async()=>{
 const {notification,newReadingToken}=await utils;
 const payload={kind:'owner_request',to:'owner@example.test',documentTitle:'Thesis',name:'<script>alert(1)</script>',email:'r@example.test',purpose:'<img onerror=evil>',affiliation:'A & B'};
 const mail=notification(payload);assert.equal(mail.html.includes('<script>'),false);assert.match(mail.html,/&lt;script&gt;/);assert.match(mail.html,/A &amp; B/);
 const approved={...payload,kind:'reader_approved',readingUrl:'https://rlk.com.np/document-reader.html#t='+newReadingToken(),expiresAt:new Date(Date.now()+3600000).toISOString()};
 assert.match(notification(approved).html,/No account or verification code/);
 assert.throws(()=>notification({...approved,readingUrl:'https://evil.test/'}));
});
