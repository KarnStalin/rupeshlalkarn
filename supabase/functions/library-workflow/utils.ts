export class PublicError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const documentPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
export function guestInput(body: Record<string, unknown>) {
  const clean = (key: string) => typeof body[key] === 'string' ? (body[key] as string).trim() : '';
  const email = clean('email').toLowerCase();
  const name = clean('name'); const purpose = clean('purpose'); const affiliation = clean('affiliation');
  if (!documentPattern.test(clean('documentId'))) throw new PublicError(400, 'Choose a document.');
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new PublicError(400, 'Enter a valid email address.');
  if (name.length < 2 || name.length > 120 || purpose.length < 15 || purpose.length > 1200 || affiliation.length > 180) throw new PublicError(400, 'Enter your name and a short purpose of at least 15 characters.');
  return { documentId: clean('documentId'), email, name, purpose, affiliation };
}
export function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
}
export async function sha256(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2,'0')).join('');
}
function base64url(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function unbase64url(text: string) { return Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0)); }
export function newReadingToken() { return base64url(crypto.getRandomValues(new Uint8Array(32))); }
async function encryptionKey(hex: string) {
  if (!/^[a-f0-9]{64}$/.test(hex)) throw new Error('Server encryption is not configured');
  return crypto.subtle.importKey('raw', Uint8Array.from(hex.match(/../g)!, s=>parseInt(s,16)), 'AES-GCM', false, ['encrypt','decrypt']);
}
export async function seal(value: unknown, key: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await encryptionKey(key),new TextEncoder().encode(JSON.stringify(value))));
  // Keep the encoded payload below the argument-stack limit for btoa.
  return base64url(iv)+'.'+base64url(encrypted);
}
export async function unseal(value: string, key: string) {
  const [iv,data] = value.split('.');
  const bytes = await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64url(iv)},await encryptionKey(key),unbase64url(data));
  return JSON.parse(new TextDecoder().decode(bytes));
}
export function notification(payload: Record<string,string>) {
  const e = escapeHtml;
  const shell = (content: string) => `<div style="font:16px/1.7 Arial,sans-serif;color:#1b314b;max-width:620px;margin:auto;padding:28px"><p style="font-size:12px;letter-spacing:1px;color:#176b75">RUPESH LAL KARN · DOCUMENT LIBRARY</p>${content}<p style="font-size:13px;color:#536278">Rupesh Lal Karn<br>https://rlk.com.np</p></div>`;
  if (payload.kind === 'owner_request') return {
    to: payload.to, subject: 'Document access requested · '+payload.documentTitle,
    html: shell(`<h1 style="font:28px Georgia,serif">New reading request</h1><h2 style="font:21px Georgia,serif">${e(payload.documentTitle)}</h2><p><strong>${e(payload.name)}</strong><br>${e(payload.email)}<br>${e(payload.affiliation || 'Not provided')}</p><p>${e(payload.purpose)}</p><p><a href="https://rlk.com.np/document-admin.html" style="display:inline-block;padding:12px 20px;background:#1b527f;color:white;text-decoration:none;border-radius:6px">Review request</a></p><p>The reader has supplied this email address. Approve a time period in your owner dashboard to send a private reading link.</p>`)
  };
  if (!/^https:\/\/rlk\.com\.np\/document-reader\.html#t=[A-Za-z0-9_-]{43}$/.test(payload.readingUrl || '')) throw new Error('Invalid email reading link');
  return { to: payload.to, subject: 'Your reading access is approved · '+payload.documentTitle,
    html: shell(`<h1 style="font:28px Georgia,serif">Your reading access is approved</h1><p>Hello ${e(payload.name)},</p><p>You can now read <strong>${e(payload.documentTitle)}</strong>.</p><p><a href="${e(payload.readingUrl)}" style="display:inline-block;padding:12px 20px;background:#1b527f;color:white;text-decoration:none;border-radius:6px">Open document</a></p><p>Access ends at <strong>${e(new Date(payload.expiresAt).toUTCString())}</strong>.</p><p>No account or verification code is needed. Keep this personal link private and do not redistribute the work.</p>`)
  };
}
