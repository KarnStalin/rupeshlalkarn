// Supabase supplies these values to Edge Functions; none belong in browser code.
const project = Deno.env.get('SUPABASE_URL')!;
const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const origin = Deno.env.get('LIBRARY_ORIGIN') || 'https://rlk.com.np';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
  'Vary': 'Origin'
};
function reply(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), { status, headers });
}
async function serverRead(path: string) {
  const response = await fetch(project + path, { headers: { apikey: secret, Authorization: `Bearer ${secret}` } });
  if (!response.ok) throw new Error('Private storage unavailable');
  return response.json();
}
Deno.serve(async request => {
  if (request.headers.get('Origin') && request.headers.get('Origin') !== origin) return reply(403, 'Origin not allowed.');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply(405, 'Use POST.');
  const authorization = request.headers.get('Authorization') || '';
  if (!/^Bearer \S+$/i.test(authorization)) return reply(401, 'Sign in to open this document.');
  try {
    const auth = await fetch(project + '/auth/v1/user', { headers: { apikey: anon, Authorization: authorization } });
    if (!auth.ok) return reply(401, 'Your session has expired. Sign in again.');
    const user = await auth.json();
    if (!user.id || !user.email || !user.email_confirmed_at) return reply(401, 'Verify your email first.');
    const body = await request.json();
    if (typeof body.documentId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(body.documentId)) return reply(400, 'Invalid document.');
    const doc = encodeURIComponent(body.documentId);
    const owners = await serverRead(`/rest/v1/library_owners?user_id=eq.${encodeURIComponent(user.id)}&select=user_id`);
    let accessUntil = Infinity;
    if (!owners.length) {
      const rows = await serverRead(`/rest/v1/document_requests?document_id=eq.${doc}&user_id=eq.${encodeURIComponent(user.id)}&status=eq.approved&select=expires_at`);
      if (!rows.length) return reply(403, 'Access has not been approved or has been revoked.');
      accessUntil = Date.parse(rows[0].expires_at);
      if (!Number.isFinite(accessUntil) || accessUntil <= Date.now()) return reply(403, 'Your access has expired.');
      const catalog = await serverRead(`/rest/v1/document_catalog?id=eq.${doc}&published=eq.true&select=id`);
      if (!catalog.length) return reply(403, 'This document is unavailable.');
    }
    const files = await serverRead(`/rest/v1/document_files?document_id=eq.${doc}&select=storage_path`);
    if (!files.length) return reply(404, 'The document has not been uploaded yet.');
    // Recalculate after lookups so a grant cannot expire while those run and
    // still produce a fresh link. Reserve a second for the signing request.
    const ttl = Math.min(60, Math.floor((accessUntil - Date.now()) / 1000) - 1);
    if (ttl < 1) return reply(403, 'Your access has expired.');
    const path = files[0].storage_path.split('/').map(encodeURIComponent).join('/');
    const signed = await fetch(`${project}/storage/v1/object/sign/research-documents/${path}`, {
      method: 'POST', headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: ttl })
    });
    if (!signed.ok) throw new Error('Signing failed');
    const result = await signed.json();
    if (typeof result.signedURL !== 'string' || !result.signedURL.startsWith('/object/sign/')) throw new Error('Invalid storage response');
    return new Response(JSON.stringify({ url: project + '/storage/v1' + result.signedURL, expiresIn: ttl }), { headers });
  } catch {
    return reply(503, 'The document could not be opened. Please try again shortly.');
  }
});
