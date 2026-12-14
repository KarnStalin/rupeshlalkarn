import * as pdfjs from './vendor/pdfjs/pdf.mjs';
const $ = selector => document.querySelector(selector);
const config = window.RLK_DOCUMENT_LIBRARY || {};
const sessionKey = 'rlk-private-reading-token';
const stage = $('#reading-stage'), viewer = $('#reading-viewer');
let token = '', pdf = null, loading = null, stopped = false, expiryTimer, heartbeat;
let currentPage = 1, pageObserver, slots = [], queue = [], activeRenders = 0, layoutVersion = 0;
let firstSize, recipient = '', resizeTimer, scrollFrame;
const project = String(config.supabaseUrl || '').replace(/\/$/, '');
const validProject = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(project);
const message = text => { $('#reading-message').textContent = text; $('#reading-message').hidden = !text; };
function forget() { try { sessionStorage.removeItem(sessionKey); } catch {} }
function exitExpanded() {
  viewer.classList.remove('is-expanded'); document.body.classList.remove('reading-expanded');
  if (document.fullscreenElement === viewer) document.exitFullscreen().catch(() => {});
}
function release(slot) {
  slot.ready = false; slot.queued = false; slot.task?.cancel();
  slot.canvas.width = 0; slot.canvas.height = 0; slot.text.textContent = '';
  slot.node.removeAttribute('data-ready'); queue = queue.filter(item => item !== slot);
}
function stop(text) {
  if (stopped) return; stopped = true; layoutVersion++;
  clearTimeout(expiryTimer); clearInterval(heartbeat); clearTimeout(resizeTimer); cancelAnimationFrame(scrollFrame); forget();
  pageObserver?.disconnect(); slots.forEach(release); slots = []; queue = [];
  stage.replaceChildren(); loading?.destroy().catch(() => {}); viewer.hidden = true;
  exitExpanded(); message(text);
}
async function manifest() {
  const response = await fetch(project + '/functions/v1/library-workflow', { method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'manifest', token }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'This reading link is unavailable.');
  const expiry = Date.parse(data.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('Your reading access has ended.');
  clearTimeout(expiryTimer); expiryTimer = setTimeout(() => stop('Your reading access has ended. Request a new link from the Document Library.'), Math.min(2147483647, expiry - Date.now()));
  return data;
}
async function checkAccess() {
  if (stopped) return false;
  try { await manifest(); return !stopped; }
  catch (error) { stop(error.message + ' Return to the Document Library to request access.'); return false; }
}
function sizeSlot(slot) {
  const natural = slot.natural || firstSize;
  const padding = parseFloat(getComputedStyle(stage).paddingLeft) + parseFloat(getComputedStyle(stage).paddingRight);
  const width = Math.max(200, stage.clientWidth - padding);
  const zoom = $('#reading-zoom').value;
  const fitWidth = Math.min(1100, width) / natural.width;
  slot.scale = zoom === 'page' ? Math.min(fitWidth, Math.max(200, stage.clientHeight - 36) / natural.height) : fitWidth * (zoom === 'width' ? 1 : Number(zoom));
  slot.node.style.width = `${natural.width * slot.scale}px`;
  slot.node.style.height = `${natural.height * slot.scale}px`;
}
function enqueue(slot) {
  if (stopped || !slot.wanted || slot.ready || slot.busy || slot.queued) return;
  slot.queued = true; queue.push(slot); pump();
}
function pump() {
  while (!stopped && activeRenders < 2 && queue.length) {
    const slot = queue.shift(); slot.queued = false;
    if (!slot.wanted || slot.ready || slot.busy) continue;
    activeRenders++; slot.busy = true;
    renderSlot(slot).finally(() => { activeRenders--; slot.busy = false; enqueue(slot); pump(); });
  }
}
async function renderSlot(slot) {
  const revision = layoutVersion; let page;
  const usable = () => !stopped && slot.wanted && revision === layoutVersion;
  try {
    // Access also remains checked by the server on every PDF range request.
    if (!await checkAccess() || !usable()) return;
    page = await pdf.getPage(slot.number); if (!usable()) return;
    slot.natural = page.getViewport({ scale: 1 }); sizeSlot(slot);
    const viewport = page.getViewport({ scale: slot.scale });
    // Bound canvas memory when readers zoom long documents on mobile.
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8000000 / (viewport.width * viewport.height)));
    slot.canvas.width = Math.ceil(viewport.width * ratio); slot.canvas.height = Math.ceil(viewport.height * ratio);
    slot.canvas.style.width = `${viewport.width}px`; slot.canvas.style.height = `${viewport.height}px`;
    slot.task = page.render({ canvasContext: slot.canvas.getContext('2d'), viewport, transform: ratio === 1 ? null : [ratio,0,0,ratio,0,0] });
    await slot.task.promise; slot.task = null; if (!usable()) return;
    const text = await page.getTextContent(); if (!usable()) return;
    slot.text.textContent = text.items.map(item => item.str || '').join(' ');
    slot.ready = true; slot.node.dataset.ready = ''; message('');
  } catch (error) {
    if (usable() && error.name !== 'RenderingCancelledException') stop('This page could not be opened. Reopen the link from your approval email.');
  } finally {
    slot.task = null;
    if (!usable()) { slot.canvas.width = 0; slot.canvas.height = 0; page?.cleanup(); }
  }
}
function updatePageCount() {
  if (!slots.length || stopped) return;
  const position = stage.scrollTop + Math.min(200, stage.clientHeight * .35);
  let low = 0, high = slots.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (slots[mid].node.offsetTop + slots[mid].node.offsetHeight < position) low = mid + 1; else high = mid;
  }
  currentPage = low + 1; $('#reading-page-count').textContent = `${currentPage} / ${pdf.numPages}`;
}
function layoutPages(preserve = true) {
  if (!pdf || stopped) return;
  const anchor = slots[currentPage - 1];
  const fraction = preserve && anchor ? (stage.scrollTop - anchor.node.offsetTop) / anchor.node.offsetHeight : 0;
  layoutVersion++; pageObserver?.disconnect(); queue = [];
  for (const slot of slots) { slot.wanted = false; release(slot); sizeSlot(slot); }
  if (preserve && anchor) stage.scrollTop = anchor.node.offsetTop + fraction * anchor.node.offsetHeight;
  pageObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const slot = slots[Number(entry.target.dataset.page) - 1];
      slot.wanted = entry.isIntersecting;
      if (slot.wanted) enqueue(slot); else release(slot);
    }
  }, { root: stage, rootMargin: '900px 0px' });
  slots.forEach(slot => pageObserver.observe(slot.node)); updatePageCount();
}
function mountPages() {
  const fragment = document.createDocumentFragment();
  for (let number = 1; number <= pdf.numPages; number++) {
    const node = document.createElement('article'); node.className = 'reading-page-slot'; node.dataset.page = number;
    node.setAttribute('aria-label', `Page ${number} of ${pdf.numPages}`);
    const canvas = document.createElement('canvas'); canvas.width = 0; canvas.height = 0;
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `Page ${number} of ${pdf.numPages}`);
    const watermark = document.createElement('div'); watermark.className = 'reading-watermark'; watermark.setAttribute('aria-hidden', 'true');
    watermark.textContent = `Private reading copy · ${recipient}`;
    const text = document.createElement('p'); text.className = 'reading-accessible';
    node.append(canvas, watermark, text); fragment.append(node);
    slots.push({ number, node, canvas, text, wanted: false, ready: false, busy: false, queued: false });
  }
  stage.replaceChildren(fragment); layoutPages(false);
}
async function start() {
  if (location.hostname === 'rlk-com-np.translate.goog') { location.replace('https://rlk.com.np/document-reader.html' + location.hash); return; }
  if (config.enabled === false || !validProject) throw new Error('The reading room is temporarily unavailable.');
  token = new URLSearchParams(location.hash.slice(1)).get('t') || '';
  if (token) { try { sessionStorage.setItem(sessionKey, token); } catch {} history.replaceState(null, '', location.pathname); }
  else { try { token = sessionStorage.getItem(sessionKey) || ''; } catch {} }
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Open the private reading link from your approval email.');
  const info = await manifest(); recipient = info.email;
  $('#reading-title').textContent = info.title;
  $('#reading-expiry').textContent = `Reading access until ${new Date(info.expiresAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`;
  pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.mjs';
  loading = pdfjs.getDocument({ url: project + '/functions/v1/library-workflow/content', httpHeaders: { apikey: config.publishableKey, 'X-Reading-Token': token }, rangeChunkSize: 262144, disableAutoFetch: true, disableStream: true, isEvalSupported: false, enableXfa: false, cMapUrl: './vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: './vendor/pdfjs/standard_fonts/', wasmUrl: './vendor/pdfjs/wasm/' });
  pdf = await loading.promise; if (stopped) return;
  firstSize = (await pdf.getPage(1)).getViewport({ scale: 1 }); if (stopped) return;
  viewer.hidden = false; mountPages(); heartbeat = setInterval(checkAccess, 30000);
}
function expandedState() {
  const expanded = document.fullscreenElement === viewer || viewer.classList.contains('is-expanded');
  $('#reading-fullscreen').textContent = expanded ? 'Exit full screen' : 'Full screen';
  $('#reading-fullscreen').setAttribute('aria-pressed', String(expanded));
  clearTimeout(resizeTimer); resizeTimer = setTimeout(() => layoutPages(), 100);
}
$('#reading-fullscreen').addEventListener('click', async () => {
  if (document.fullscreenElement === viewer || viewer.classList.contains('is-expanded')) exitExpanded();
  else {
    try { if (!viewer.requestFullscreen) throw new Error('Unavailable'); await viewer.requestFullscreen(); }
    catch { viewer.classList.add('is-expanded'); document.body.classList.add('reading-expanded'); }
  }
  expandedState();
});
document.addEventListener('fullscreenchange', expandedState);
$('#reading-zoom').addEventListener('change', () => layoutPages());
stage.addEventListener('scroll', () => { cancelAnimationFrame(scrollFrame); scrollFrame = requestAnimationFrame(updatePageCount); }, { passive: true });
stage.addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && ['p','s'].includes(event.key.toLowerCase())) event.preventDefault();
  if (event.key === 'Escape' && viewer.classList.contains('is-expanded')) { exitExpanded(); expandedState(); $('#reading-fullscreen').focus(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkAccess(); });
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => layoutPages(), 200); });
window.addEventListener('pagehide', () => { pageObserver?.disconnect(); slots.forEach(release); loading?.destroy().catch(() => {}); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
start().catch(error => stop(error.message + ' You can request access through the Document Library.'));
