import { PublicError, guestInput, documentPattern, uuidPattern, sha256, newReadingToken, seal, unseal, notification } from './utils.ts';
const project = Deno.env.get('SUPABASE_URL')!;
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
const origin = Deno.env.get('LIBRARY_ORIGIN') || 'https://rlk.com.np';
const ownerEmail = Deno.env.get('LIBRARY_OWNER_EMAIL')!;
const linkKey = Deno.env.get('LIBRARY_LINK_KEY')!;
const workerKey = Deno.env.get('LIBRARY_MAIL_WORKER_TOKEN')!;
const rateSalt = Deno.env.get('LIBRARY_RATE_SALT')!;
const resendKey = Deno.env.get('RESEND_API_KEY');
const mailConfigured = /^re_[A-Za-z0-9_-]{20,100}$/.test(resendKey||'');
const cors = {
  'Access-Control-Allow-Origin':origin, 'Vary':'Origin', 'Cache-Control':'no-store, private',
  'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-reading-token,range',
  'Access-Control-Allow-Methods':'GET,POST,OPTIONS',
  'Access-Control-Expose-Headers':'Accept-Ranges,Content-Range,Content-Length',
  'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'
};
const authHeaders = {apikey:service,Authorization:`Bearer ${service}`};
function json(data: unknown,status=200) { return new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}}); }
async function db(path: string, method='GET', body?: unknown) {
  const response = await fetch(project+'/rest/v1/'+path,{method,headers:{...authHeaders,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body)});
  if (!response.ok) {
    const error = await response.json().catch(()=>({}));
    const known = ['Request limit reached. Please try later.','Please wait before requesting this document again.','Upload the private PDF before approving.','Choose a future access period within 90 days.'];
    if (known.includes(error.message)) throw new PublicError(400,error.message);
    throw new Error('Database operation failed');
  }
  if(response.status===204)return null;
  return response.json();
}
const rpc = (name: string,body: unknown) => db('rpc/'+name,'POST',body);
async function owner(request: Request) {
  const bearer=request.headers.get('Authorization')||'';
  if(!/^Bearer \S+$/i.test(bearer))throw new PublicError(401,'Owner sign-in required.');
  const r=await fetch(project+'/auth/v1/user',{headers:{apikey:anon,Authorization:bearer}});
  if(!r.ok)throw new PublicError(401,'Your owner session has expired. Sign in again.');
  const user=await r.json();
  if(!user.id||!user.email_confirmed_at)throw new PublicError(403,'Owner access required.');
  const rows=await db('library_owners?user_id=eq.'+encodeURIComponent(user.id)+'&select=user_id');
  if(!rows.length)throw new PublicError(403,'Owner access required.');
  return user;
}
async function documentInfo(id: string, published=true) {
  if(!documentPattern.test(id||''))throw new PublicError(400,'Invalid document.');
  const rows=await db('document_catalog?id=eq.'+encodeURIComponent(id)+(published?'&published=eq.true':'')+'&select=id,title');
  if(!rows.length)throw new PublicError(404,'This document is unavailable.');
  return rows[0];
}
async function readingGrant(token: unknown) {
  if(typeof token!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(token))throw new PublicError(403,'Open the private reading link from your approval email.');
  const rows=await db('reading_grants?token_hash=eq.'+await sha256(token)+'&revoked_at=is.null&select=*');
  if(!rows.length)throw new PublicError(410,'This reading link is no longer active.');
  const grant=rows[0];let expiry=Date.parse(grant.expires_at);
  if(!Number.isFinite(expiry)||expiry<=Date.now())throw new PublicError(410,'Your reading access has ended.');
  if(grant.request_id) {
    const requests=await db('reading_requests?id=eq.'+grant.request_id+'&status=eq.approved&select=expires_at');
    if(!requests.length)throw new PublicError(410,'Your reading access has ended.');
    expiry=Math.min(expiry,Date.parse(requests[0].expires_at));
    if(!Number.isFinite(expiry)||expiry<=Date.now())throw new PublicError(410,'Your reading access has ended.');
  } else {
    const owners=await db('library_owners?user_id=eq.'+grant.owner_preview_user+'&select=user_id');
    if(!owners.length)throw new PublicError(410,'Owner preview has ended.');
  }
  const doc=await documentInfo(grant.document_id,!grant.owner_preview_user);
  const files=await db('document_files?document_id=eq.'+encodeURIComponent(doc.id)+'&select=storage_path');
  if(!files.length)throw new PublicError(404,'This document is temporarily unavailable.');
  return {grant,doc,path:files[0].storage_path,expiry};
}
async function sendMail(jobId: string|null=null) {
  if(!mailConfigured)return {sent:0,queued:true};
  const jobs=await rpc('claim_reading_mail',{p_job:jobId});let sent=0;
  for(const job of jobs) {
    try {
      if(job.kind==='reader_approved') {
        const rows=await db('reading_requests?id=eq.'+job.request_id+'&status=eq.approved&select=expires_at');
        if(!rows.length||Date.parse(rows[0].expires_at)<=Date.now()) {
          await db('reading_mail_outbox?id=eq.'+job.id,'PATCH',{status:'cancelled',payload_encrypted:null,updated_at:new Date().toISOString()});continue;
        }
      }
      const payload=await unseal(job.payload_encrypted,linkKey);const message=notification(payload);
      const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${resendKey}`,'Content-Type':'application/json','Idempotency-Key':'rlk-library-'+job.id},body:JSON.stringify({from:'Rupesh Lal Karn <library@rlk.com.np>',to:[message.to],subject:message.subject,html:message.html})});
      if(!r.ok)throw new Error('Email provider returned HTTP '+r.status);
      await rpc('finish_reading_mail',{p_job:job.id,p_sent:true,p_error:null});sent++;
    } catch(error) {
      const message=error instanceof Error&&/^Email provider returned HTTP \d+$/.test(error.message)?error.message:'Email delivery will be retried.';
      await rpc('finish_reading_mail',{p_job:job.id,p_sent:false,p_error:message});
    }
  }
  return {sent,queued:sent<jobs.length};
}
Deno.serve(async request=>{
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==origin)return json({error:'Origin not allowed.'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  try {
    const content=new URL(request.url).pathname.endsWith('/content');
    if(content&&request.method==='GET') {
      const info=await readingGrant(request.headers.get('X-Reading-Token'));
      const path=info.path.split('/').map(encodeURIComponent).join('/');const headers:Record<string,string>={...authHeaders};
      const range=request.headers.get('Range');
      if(range) {if(!/^bytes=\d+-\d*$/.test(range))throw new PublicError(416,'Invalid page range.');headers.Range=range;}
      const file=await fetch(project+'/storage/v1/object/authenticated/research-documents/'+path,{headers,signal:request.signal});
      if(!file.ok)throw new PublicError(file.status===416?416:503,'The document could not be read.');
      if(info.expiry<=Date.now())throw new PublicError(410,'Your reading access has ended.');
      const output=new Headers({...cors,'Content-Type':'application/pdf','Content-Disposition':'inline; filename="reading-copy.pdf"','Accept-Ranges':'bytes'});
      for(const h of ['Content-Length','Content-Range'])if(file.headers.has(h))output.set(h,file.headers.get(h)!);
      return new Response(file.body,{status:file.status,headers:output});
    }
    if(request.method!=='POST')throw new PublicError(405,'Use POST.');
    const raw=await request.text();if(raw.length>16000)throw new PublicError(413,'Request too large.');
    let body:Record<string,unknown>;try{body=JSON.parse(raw);}catch{throw new PublicError(400,'Invalid request.');}
    if(!body||typeof body!=='object')throw new PublicError(400,'Invalid request.');
    if(body.action==='manifest') {
      const info=await readingGrant(body.token);
      return json({title:info.doc.title,email:info.grant.recipient_email,expiresAt:new Date(info.expiry).toISOString(),documentId:info.doc.id});
    }
    if(body.action==='request') {
      if(body.website)return json({message:'Your request has been submitted.'},202);
      if(!mailConfigured)throw new PublicError(503,'Requests are temporarily unavailable. Please contact the author by email.');
      const input=guestInput(body);const doc=await documentInfo(input.documentId);const job=crypto.randomUUID();
      const ip=(request.headers.get('X-Forwarded-For')||request.headers.get('CF-Connecting-IP')||'unknown').split(',').at(-1)!.trim();
      const payload=await seal({kind:'owner_request',to:ownerEmail,documentTitle:doc.title,name:input.name,email:input.email,affiliation:input.affiliation,purpose:input.purpose},linkKey);
      await rpc('submit_reading_request',{p_document:doc.id,p_email:input.email,p_name:input.name,p_affiliation:input.affiliation,p_purpose:input.purpose,p_ip_hash:await sha256(rateSalt+':'+ip),p_job:job,p_payload:payload});
      await sendMail(job);
      return json({message:'Request submitted. If approved, a private reading link will be emailed to you.'},202);
    }
    if(body.action==='deliver-mail') {
      const bearer=request.headers.get('Authorization')||'';
      if(bearer!==`Bearer ${workerKey}`)await owner(request);
      return json(await sendMail());
    }
    const user=await owner(request);
    if(body.action==='preview') {
      const doc=await documentInfo(String(body.documentId||''),false);
      const files=await db('document_files?document_id=eq.'+doc.id+'&select=document_id');if(!files.length)throw new PublicError(404,'Upload this PDF first.');
      const token=newReadingToken();const expiry=new Date(Date.now()+3600000).toISOString();
      await db('reading_grants','POST',{document_id:doc.id,token_hash:await sha256(token),recipient_email:user.email,owner_preview_user:user.id,expires_at:expiry});
      return json({readingUrl:origin+'/document-reader.html#t='+token,expiresAt:expiry});
    }
    if(body.action==='retry-mail') {
      if(!uuidPattern.test(String(body.requestId||'')))throw new PublicError(400,'Invalid request.');
      await db('reading_mail_outbox?request_id=eq.'+body.requestId+'&status=in.(pending,failed)','PATCH',{attempts:0,next_attempt_at:new Date().toISOString()});
      return json(await sendMail());
    }
    if(body.action==='review') {
      if(!uuidPattern.test(String(body.requestId||''))||!uuidPattern.test(String(body.operationId||'')))throw new PublicError(400,'Invalid request.');
      const rows=await db('reading_requests?id=eq.'+body.requestId+'&select=*');if(!rows.length)throw new PublicError(404,'Request not found.');
      const r=rows[0];const doc=await documentInfo(r.document_id,false);
      const decision=body.decision==='resend'?'approved':String(body.decision);
      if(!['approved','denied','revoked'].includes(decision))throw new PublicError(400,'Invalid decision.');
      let expiry:string|null=null;let payload:string|null=null;let hash:string|null=null;
      if(decision==='approved') {
        if(!mailConfigured)throw new PublicError(503,'Automatic email is not configured yet.');
        const files=await db('document_files?document_id=eq.'+doc.id+'&select=document_id');if(!files.length)throw new PublicError(400,'Upload the private PDF before approving.');
        const hours=Number(body.hours);
        if(body.decision==='resend') {
          if(r.status!=='approved'||Date.parse(r.expires_at)<=Date.now()+30000)throw new PublicError(400,'Choose a new access period first.');
          expiry=r.expires_at;
        } else {
          if(!Number.isInteger(hours)||hours<1||hours>2160)throw new PublicError(400,'Choose an access period within 90 days.');
          expiry=new Date(Date.now()+hours*3600000).toISOString();
        }
        const token=newReadingToken();hash=await sha256(token);
        payload=await seal({kind:'reader_approved',to:r.email,name:r.requester_name,documentTitle:doc.title,expiresAt:expiry,readingUrl:origin+'/document-reader.html#t='+token},linkKey);
      }
      const job=await rpc('decide_reading_request',{p_owner:user.id,p_request:r.id,p_decision:decision,p_expiry:expiry,p_hash:hash,p_job:body.operationId,p_payload:payload});
      let readingUrl:string|undefined;
      if(job) {
        const jobs=await db('reading_mail_outbox?id=eq.'+job+'&select=payload_encrypted');
        if(jobs[0]?.payload_encrypted)readingUrl=(await unseal(jobs[0].payload_encrypted,linkKey)).readingUrl;
        await sendMail(job);
      }
      const updated=await db('reading_requests?id=eq.'+r.id+'&select=status,expires_at,approval_emailed_at');
      return json({...updated[0],emailSent:Boolean(updated[0].approval_emailed_at),readingUrl});
    }
    throw new PublicError(400,'Unknown action.');
  } catch(error) {
    if(error instanceof PublicError)return json({error:error.message},error.status);
    if(error instanceof Error&&error.name==='AbortError')return json({error:'Reading request cancelled.'},499);
    return json({error:'The request could not be completed. Please try again shortly.'},503);
  }
});
