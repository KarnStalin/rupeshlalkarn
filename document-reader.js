import * as pdfjs from './vendor/pdfjs/pdf.mjs';
const $ = selector => document.querySelector(selector);
const config = window.RLK_DOCUMENT_LIBRARY || {};
const sessionKey = 'rlk-private-reading-token';
let token = '', pdf = null, loading = null, rendering = null, currentPage = 1, stopped = false, expiryTimer, heartbeat;
let expiresAt = 0, busy = false;
const project = String(config.supabaseUrl || '').replace(/\/$/, '');
const validProject = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(project);
const message = text => { $('#reading-message').textContent = text; $('#reading-message').hidden = !text; };
function forget() { try { sessionStorage.removeItem(sessionKey); } catch {} }
function stop(text) {
  if (stopped) return; stopped = true;
  clearTimeout(expiryTimer); clearInterval(heartbeat); forget();
  rendering?.cancel(); loading?.destroy().catch(() => {});
  $('#reading-canvas').width = 0; $('#reading-canvas').height = 0;
  $('#reading-accessible').textContent = ''; $('#reading-watermark').textContent = '';
  $('#reading-stage').hidden = true; $('#reading-tools').hidden = true;
  message(text);
}
async function manifest() {
  const response = await fetch(project + '/functions/v1/library-workflow', { method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'manifest', token }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'This reading link is unavailable.');
  if (!Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt) <= Date.now()) throw new Error('Your reading access has ended.');
  expiresAt = Date.parse(data.expiresAt);
  clearTimeout(expiryTimer); expiryTimer = setTimeout(() => stop('Your reading access has ended. Request a new link from the Document Library.'), Math.min(2147483647, expiresAt - Date.now()));
  return data;
}
async function checkAccess() {
  if (stopped) return;
  try { await manifest(); } catch (error) { stop(error.message + ' Return to the Document Library to request access.'); }
}
function controls() {
  $('#reading-prev').disabled = busy || currentPage <= 1;
  $('#reading-next').disabled = busy || currentPage >= pdf.numPages;
  $('#reading-zoom').disabled = busy;
  $('#reading-page-count').textContent = `${currentPage} / ${pdf.numPages}`;
}
async function renderPage() {
  if (busy || stopped) return;
  busy = true; controls();
  try {
    await checkAccess(); if (stopped) return;
    const page = await pdf.getPage(currentPage); if (stopped) return;
    const natural = page.getViewport({ scale: 1 });
    const width = Math.min(1100, $('#reading-stage').clientWidth - 24);
    const height = Math.max(350, window.innerHeight - 240);
    const scale = Math.min(width / natural.width, height / natural.height) * Number($('#reading-zoom').value);
    const viewport = page.getViewport({ scale }); const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = $('#reading-canvas'); canvas.width = Math.ceil(viewport.width * ratio); canvas.height = Math.ceil(viewport.height * ratio);
    canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
    canvas.setAttribute('aria-label', `Page ${currentPage} of ${pdf.numPages}`);
    rendering = page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: ratio === 1 ? null : [ratio,0,0,ratio,0,0] });
    await rendering.promise; rendering = null;
    if (stopped) return;
    const text = await page.getTextContent();
    if (stopped) return;
    $('#reading-accessible').textContent = text.items.map(item => item.str || '').join(' ');
    $('#reading-accessible').hidden = false;
    message('');
  } catch (error) {
    if (!stopped && error.name !== 'RenderingCancelledException') stop('This page could not be opened. Reopen the link from your approval email.');
  } finally { busy = false; if (pdf && !stopped) controls(); }
}
async function start() {
  if (location.hostname === 'rlk-com-np.translate.goog') {
    location.replace('https://rlk.com.np/document-reader.html' + location.hash); return;
  }
  if (config.enabled === false || !validProject) throw new Error('The reading room is temporarily unavailable.');
  const fragment = new URLSearchParams(location.hash.slice(1));
  token = fragment.get('t') || '';
  if (token) {
    try { sessionStorage.setItem(sessionKey, token); } catch {}
    history.replaceState(null, '', location.pathname);
  } else { try { token = sessionStorage.getItem(sessionKey) || ''; } catch {} }
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Open the private reading link from your approval email.');
  const info = await manifest();
  $('#reading-title').textContent = info.title;
  $('#reading-expiry').textContent = `Reading access until ${new Date(info.expiresAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`;
  $('#reading-watermark').textContent = `Private reading copy · ${info.email}`;
  pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.mjs';
  loading = pdfjs.getDocument({ url: project + '/functions/v1/library-workflow/content', httpHeaders: { apikey: config.publishableKey, 'X-Reading-Token': token }, rangeChunkSize: 262144, disableAutoFetch: true, disableStream: true, isEvalSupported: false, enableXfa: false, cMapUrl: './vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: './vendor/pdfjs/standard_fonts/', wasmUrl: './vendor/pdfjs/wasm/' });
  pdf = await loading.promise;
  if (stopped) return;
  $('#reading-stage').hidden = false; $('#reading-tools').hidden = false;
  await renderPage();
  heartbeat = setInterval(checkAccess, 30000);
}
$('#reading-prev').addEventListener('click', () => { if (!busy && currentPage > 1) { currentPage--; renderPage(); } });
$('#reading-next').addEventListener('click', () => { if (!busy && pdf && currentPage < pdf.numPages) { currentPage++; renderPage(); } });
$('#reading-zoom').addEventListener('change', renderPage);
$('#reading-stage').addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && ['p','s'].includes(event.key.toLowerCase())) event.preventDefault();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkAccess(); });
let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (pdf) renderPage(); }, 250); });
window.addEventListener('pagehide', () => { rendering?.cancel(); loading?.destroy().catch(() => {}); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
start().catch(error => stop(error.message + ' You can request access through the Document Library.'));
