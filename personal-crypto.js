/* Browser-side authenticated encryption. The passphrase and plaintext keys never leave this device. */
((factory) => {
 const crypto = factory(globalThis.crypto);
 if (typeof module === 'object' && module.exports) module.exports = crypto;
 else globalThis.RLKPersonalCrypto = crypto;
})(engine => {
 'use strict';
 const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8',{fatal:true});
 const iterations = 600000;
 const bytes = value => value instanceof Uint8Array ? value : new Uint8Array(value);
 function b64(value) {
  let result=''; const data=bytes(value);
  for(let i=0;i<data.length;i+=8192) result+=String.fromCharCode(...data.subarray(i,i+8192));
  return btoa(result);
 }
 function unb64(value,max=300000) {
  if(typeof value!=='string'||value.length>max||!value.length||value.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Invalid encrypted data.');
  return Uint8Array.from(atob(value),c=>c.charCodeAt(0));
 }
 function passCheck(passphrase) {
  if(typeof passphrase!=='string'||passphrase.trim().length<12||passphrase.length>1024) throw new Error('Use a journal passphrase of at least 12 characters.');
 }
 const random = length => engine.getRandomValues(new Uint8Array(length));
 async function wrapKey(passphrase,salt,count) {
  passCheck(passphrase);
  if(!Number.isInteger(count)||count<600000||count>2000000||salt.length!==16) throw new Error('Unsupported journal key settings.');
  const raw=encoder.encode(passphrase);
  try {
   const material=await engine.subtle.importKey('raw',raw,'PBKDF2',false,['deriveKey']);
   return await engine.subtle.deriveKey({name:'PBKDF2',salt,iterations:count,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  } finally { raw.fill(0); }
 }
 async function sealBytes(key,value,context) {
  const iv=random(12), result=await engine.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(context),tagLength:128},key,value);
  return {iv,ciphertext:new Uint8Array(result)};
 }
 async function openBytes(key,iv,ciphertext,context) {
  if(iv.length!==12||ciphertext.length<16) throw new Error('Invalid encrypted data.');
  return new Uint8Array(await engine.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(context),tagLength:128},key,ciphertext));
 }
 async function seal(key,value,context) {
  const raw=encoder.encode(JSON.stringify(value));
  try { const encrypted=await sealBytes(key,raw,context);return {v:1,iv:b64(encrypted.iv),ciphertext:b64(encrypted.ciphertext)}; }
  finally { raw.fill(0); }
 }
 async function open(key,envelope,context) {
  if(!envelope||envelope.v!==1) throw new Error('Unsupported encrypted entry.');
  const raw=await openBytes(key,unb64(envelope.iv,16),unb64(envelope.ciphertext),context);
  try{return JSON.parse(decoder.decode(raw));} finally{raw.fill(0);}
 }
 async function createVault(passphrase,ownerId) {
  passCheck(passphrase);const id=engine.randomUUID(),salt=random(16),raw=random(32);
  try {
   const wrapping=await wrapKey(passphrase,salt,iterations),encrypted=await sealBytes(wrapping,raw,`rlk:v1:wrap:${ownerId}:${id}`);
   const key=await engine.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
   return {key,settings:{owner_id:ownerId,id,version:1,salt:b64(salt),iterations,wrapped_key:{v:1,iv:b64(encrypted.iv),ciphertext:b64(encrypted.ciphertext)}}};
  } finally{raw.fill(0);}
 }
 async function unlockVault(passphrase,settings,ownerId) {
  if(settings.owner_id!==ownerId||settings.version!==1||!settings.id||settings.wrapped_key?.v!==1) throw new Error('Invalid journal key settings.');
  const wrapping=await wrapKey(passphrase,unb64(settings.salt,24),settings.iterations);
  let raw;
  try {
   raw=await openBytes(wrapping,unb64(settings.wrapped_key.iv,16),unb64(settings.wrapped_key.ciphertext,200),`rlk:v1:wrap:${ownerId}:${settings.id}`);
   if(raw.length!==32) throw new Error('Invalid journal key.');
   return await engine.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
  } catch {throw new Error('The journal passphrase did not unlock this journal.');}
  finally{raw?.fill(0);}
 }
 async function sealFile(key,value,context) {
  const result=await sealBytes(key,value,context),packed=new Uint8Array(13+result.ciphertext.length);
  packed[0]=1;packed.set(result.iv,1);packed.set(result.ciphertext,13);return packed;
 }
 async function openFile(key,value,context) {
  const packed=bytes(value);if(packed[0]!==1) throw new Error('Unsupported encrypted photo.');
  return openBytes(key,packed.slice(1,13),packed.slice(13),context);
 }
 return {createVault,unlockVault,seal,open,sealFile,openFile};
});
