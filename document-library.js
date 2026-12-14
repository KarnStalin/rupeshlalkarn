/* Anonymous requests; owner-only administration. Authorization stays on the server. */
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const page = document.body.dataset.libraryPage;
  if (!page) return;
  if (location.hostname === 'rlk-com-np.translate.goog') return;
  const config = window.RLK_DOCUMENT_LIBRARY || {};
  const sessionKey = 'rlk-document-session-v1';
  let session = null;
  let catalog = [];
  let requests = [];
  let selected = null;
  let owner = false;
  let loginEmail = '';
  function validConfig() {
    try {
      const url = new URL(config.supabaseUrl);
      if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) || url.pathname !== '/' || url.search || url.hash || url.username || url.password) return false;
      const key = config.publishableKey || '';
      if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
      if (!key.startsWith('ey')) return false;
      const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return payload.role === 'anon';
    } catch { return false; }
  }
  if (config.enabled === false || !validConfig()) return; // Email links work until backend activation.
  const project = config.supabaseUrl.replace(/\/$/, '');
  const key = config.publishableKey;
  try {
    session = page === 'owner' ? JSON.parse(sessionStorage.getItem(sessionKey)) : null;
    if (!session || typeof session.token !== 'string' || session.expiresAt <= Date.now()) session = null;
  } catch { session = null; }
  function saveSession(value) {
    session = value;
    try { if (value) sessionStorage.setItem(sessionKey, JSON.stringify(value)); else sessionStorage.removeItem(sessionKey); } catch { /* In-memory sessions still work. */ }
  }
  function feedback(selector, text, error = false) {
    const node = $(selector);
    if (!node) return;
    node.textContent = text;
    node.dataset.error = String(error);
  }
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  async function api(path, options = {}) {
    const headers = { apikey: key, ...options.headers };
    if (session) {
      if (session.expiresAt <= Date.now()) { saveSession(null); renderSession(); throw new Error('Your session has expired. Please verify your email again.'); }
      headers.Authorization = `Bearer ${session.token}`;
    } else if (key.startsWith('ey')) headers.Authorization = `Bearer ${key}`;
    if (options.json !== undefined) { headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(options.json); }
    const response = await fetch(project + path, { ...options, headers, cache: 'no-store', referrerPolicy: 'no-referrer' });
    let data;
    if (response.status === 204) return null;
    const text = await response.text();
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) {
      const message = data?.message || data?.error_description || data?.error;
      throw new Error(typeof message === 'string' ? message.slice(0, 220) : 'The request could not be completed. Please try again.');
    }
    return data;
  }
  async function busy(button, action, target) {
    button.disabled = true;
    try { await action(); } catch (error) { feedback(target, error.message, true); }
    finally { button.disabled = false; }
  }
  function renderSession() {
    if (page !== 'owner') return;
    $('#email-form').hidden = Boolean(session);
    $('#code-form').hidden = true;
    $('#session-panel').hidden = !session;
    $('#session-email').textContent = session?.email || '';
    if (!session) { owner = false; if ($('#owner-workspace')) $('#owner-workspace').hidden = true; }
  }
  const date = value => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  function state(request) { return request.status === 'approved' && Date.parse(request.expires_at) <= Date.now() ? 'expired' : request.status; }
  function requestLink(doc) {
    const button = element('button', 'Request access →', 'library-button'); button.type = 'button';
    button.addEventListener('click', () => {
      selected = doc; $('#request-document').textContent = doc.title;
      feedback('#request-message', ''); $('#request-dialog').showModal();
    });
    return button;
  }
  function renderCatalog() {
    const root = $('#library-catalog');
    if (!root) return;
    root.replaceChildren();
    for (const doc of catalog) {
      const card = element('article', undefined, 'library-document'); card.id = doc.id;
      const spine = element('div', undefined, 'document-spine'); spine.setAttribute('aria-hidden', 'true'); spine.append(element('span', 'RLK'));
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('viewBox', '0 0 48 60');
      const outline = document.createElementNS('http://www.w3.org/2000/svg', 'path'); outline.setAttribute('d', 'M9 3h22l10 10v44H9zM31 3v12h10M17 29h16M17 37h16M17 45h10'); icon.append(outline); spine.prepend(icon);
      const details = element('div', undefined, 'document-details');
      const title = element('h2', doc.title, 'notranslate'); title.setAttribute('translate', 'no'); title.lang = 'en';
      const actions = element('div', undefined, 'library-actions');
      const availability = 'Available upon request';
      actions.append(requestLink(doc));
      const scope = { 'masters-thesis': 'masters-thesis.html', 'undergraduate-report': 'undergraduate-project.html' }[doc.id];
      if (scope) { const link = element('a', 'Scope & methods'); link.href = scope; actions.append(link); }
      details.append(element('p', `${doc.category} · ${doc.year}`, 'eyebrow'), title, element('p', doc.description), element('p', availability, 'document-availability'), actions);
      card.append(spine, details); root.append(card);
    }
    if (!catalog.length) root.append(element('p', 'No documents are currently listed.'));
  }
  async function refresh() {
    catalog = await api('/rest/v1/document_catalog?select=id,title,category,year,description,published&order=year.desc,id.asc');
    if (page === 'owner') await loadOwner(); else renderCatalog();
  }
  async function openDocument(id) {
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const result = await api('/functions/v1/library-workflow', { method: 'POST', json: { action: 'preview', documentId: id } });
      const url = new URL(result.readingUrl);
      if (url.origin !== location.origin || url.pathname !== '/document-reader.html') throw new Error('The document link could not be verified.');
      if (tab) tab.location.replace(url.href); else throw new Error('Allow a new browser tab to open the document.');
    } catch (error) {
      if (tab) tab.close();
      feedback(page === 'owner' ? '#owner-message' : '#auth-message', error.message, true);
    }
  }
  async function loadOwner() {
    if (!session) return;
    owner = await api('/rest/v1/rpc/is_library_owner', { method: 'POST', json: {} });
    if (!owner) { feedback('#auth-message', 'This verified account does not have owner access.', true); return; }
    requests = await api('/rest/v1/reading_requests?select=*&order=requested_at.desc');
    $('#owner-workspace').hidden = false;
    feedback('#auth-message', 'Owner access verified.');
    const files = await api('/rest/v1/document_files?select=document_id,original_name,storage_path,updated_at');
    $('#owner-summary').textContent = `${requests.filter(item => state(item) === 'pending').length} pending · ${requests.filter(item => state(item) === 'approved').length} active approvals`;
    const list = $('#owner-requests'); list.replaceChildren();
    if (!requests.length) list.append(element('p', 'No access requests yet.'));
    for (const request of requests) {
      const doc = catalog.find(item => item.id === request.document_id);
      const card = element('article', undefined, 'owner-request');
      card.append(element('span', state(request), 'request-state'), element('h3', doc?.title || request.document_id), element('p', `${request.requester_name} · ${request.affiliation}\n${request.email}`), element('p', request.purpose), element('p', `Requested ${date(request.requested_at)}${request.expires_at ? ` · Access until ${date(request.expires_at)}` : ''}`));
      const actions = element('div', undefined, 'library-actions');
      const duration = element('select'); duration.setAttribute('aria-label', `Access period for ${request.email}`);
      for (const [hours, label] of [[1,'1 hour'],[24,'24 hours'],[168,'7 days'],[720,'30 days']]) { const option = element('option', label); option.value = hours; option.selected = hours === 24; duration.append(option); }
      actions.append(duration);
      const decisions = [['approved', state(request) === 'approved' ? 'Extend & email' : 'Approve & email']];
      if (state(request) === 'pending') decisions.push(['denied', 'Decline']);
      if (state(request) === 'approved') decisions.push(['resend', 'Send new link'], ['revoked', 'Revoke access']);
      for (const [decision, label] of decisions) {
        const button = element('button', label, decision === 'approved' ? 'library-button' : 'library-secondary'); button.type = 'button';
        button.addEventListener('click', () => busy(button, async () => {
          button.dataset.operation ||= crypto.randomUUID();
          const result = await api('/functions/v1/library-workflow', { method: 'POST', json: { action: 'review', requestId: request.id, decision, hours: Number(duration.value), operationId: button.dataset.operation } });
          await refresh(); feedback('#owner-message', ['approved','resend'].includes(decision) ? (result.emailSent ? 'Access saved. The reading link has been emailed to the reader.' : 'Access saved. Email is queued for delivery; use Retry email if needed.') : 'Access decision saved.');
        }, '#owner-message')); actions.append(button);
      }
      if (state(request) === 'approved') {
        card.append(element('p', request.approval_emailed_at ? `Reading link emailed ${date(request.approval_emailed_at)}.` : 'Approval email awaiting delivery.', 'library-small'));
        if (!request.approval_emailed_at) {
          const retry = element('button', 'Retry email', 'library-secondary'); retry.type = 'button';
          retry.addEventListener('click', () => busy(retry, async () => {
            const result = await api('/functions/v1/library-workflow', { method: 'POST', json: { action: 'retry-mail', requestId: request.id } });
            await refresh(); feedback('#owner-message', result.sent ? 'Email sent.' : 'Email is queued. Please try again shortly.');
          }, '#owner-message')); actions.append(retry);
        }
      }
      card.append(actions); list.append(card);
    }
    const select = $('#upload-document'); select.replaceChildren();
    const fileList = $('#owner-files'); fileList.replaceChildren();
    for (const doc of catalog) {
      const option = element('option', doc.title); option.value = doc.id; select.append(option);
      const file = files.find(item => item.document_id === doc.id);
      const row = element('p', `${doc.title}: ${file ? file.original_name : 'No PDF uploaded'}`);
      if (file) { const preview = element('button', 'Preview', 'library-text-button'); preview.type = 'button'; preview.addEventListener('click', () => openDocument(doc.id)); row.append(preview); }
      fileList.append(row);
    }
  }
  document.querySelectorAll('[data-connected]').forEach(node => { node.hidden = false; });
  $('#library-notice').textContent = page === 'owner' ? 'Only the verified owner account can approve requests or manage private files.' : 'Request access with your name, email and purpose. No account or email verification is needed. If approved, you will receive a private reading link by email.';
  renderSession();
  if (page === 'owner') {
  $('#email-form').addEventListener('submit', event => {
    event.preventDefault();
    busy(event.submitter, async () => {
      loginEmail = $('#reader-email').value.trim();
      await api('/auth/v1/otp', { method: 'POST', json: { email: loginEmail, create_user: true } });
      $('#email-form').hidden = true; $('#code-form').hidden = false; $('#code-email').textContent = loginEmail;
      feedback('#auth-message', 'Check your email for the verification code.'); $('#reader-code').focus();
    }, '#auth-message');
  });
  $('#change-email').addEventListener('click', () => { $('#email-form').hidden = false; $('#code-form').hidden = true; $('#reader-email').focus(); });
  $('#code-form').addEventListener('submit', event => {
    event.preventDefault();
    busy(event.submitter, async () => {
      const result = await api('/auth/v1/verify', { method: 'POST', json: { email: loginEmail, token: $('#reader-code').value.trim(), type: 'email' } });
      if (!result.access_token || !result.user?.email || !result.expires_in) throw new Error('Email verification could not be completed.');
      saveSession({ token: result.access_token, email: result.user.email, expiresAt: Date.now() + result.expires_in * 1000 });
      $('#reader-code').value = ''; renderSession(); feedback('#auth-message', 'Owner email verified. Loading your workspace.');
      await refresh();
    }, '#auth-message');
  });
  $('#sign-out').addEventListener('click', async () => {
    try { await api('/auth/v1/logout?scope=local', { method: 'POST' }); } catch { /* Always clear the local session. */ }
    saveSession(null); requests = []; renderSession(); renderCatalog(); feedback('#auth-message', 'Signed out.');
  });
  $('#refresh-access').addEventListener('click', event => busy(event.currentTarget, refresh, '#auth-message'));
  }
  if (page === 'reader') {
    $('[data-close-dialog]').addEventListener('click', () => $('#request-dialog').close());
    $('#request-form').addEventListener('submit', event => {
      event.preventDefault();
      busy(event.submitter, async () => {
        if (!selected) throw new Error('Choose a document first.');
        const result = await api('/functions/v1/library-workflow', { method: 'POST', json: { action: 'request', documentId: selected.id, name: $('#request-name').value.trim(), email: $('#request-email').value.trim(), affiliation: $('#request-affiliation').value.trim(), purpose: $('#request-purpose').value.trim(), website: $('#request-website').value } });
        $('#request-dialog').close(); $('#request-form').reset(); selected = null;
        feedback('#library-notice', result.message || 'Request submitted. If approved, a private reading link will be emailed to you.');
        $('#library-notice').scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, '#request-message');
    });
  } else {
    $('#catalog-year').value = new Date().getFullYear();
    $('#refresh-requests').addEventListener('click', event => busy(event.currentTarget, refresh, '#owner-message'));
    $('#upload-form').addEventListener('submit', event => {
      event.preventDefault();
      busy(event.submitter, async () => {
        if (!owner) throw new Error('Owner access required.');
        const file = $('#upload-pdf').files[0];
        if (!file || !file.name.toLowerCase().endsWith('.pdf') || file.size > 50 * 1024 * 1024 || await file.slice(0,5).text() !== '%PDF-') throw new Error('Choose a PDF file no larger than 50 MB.');
        const id = $('#upload-document').value;
        const path = `${id}/${crypto.randomUUID()}.pdf`;
        await api(`/storage/v1/object/research-documents/${path}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/pdf', 'x-upsert': 'false' } });
        try {
          await api('/rest/v1/document_files?on_conflict=document_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, json: { document_id: id, storage_path: path, original_name: file.name.slice(0,255), updated_at: new Date().toISOString() } });
        } catch (error) {
          try { await api('/storage/v1/object/research-documents', { method: 'DELETE', json: { prefixes: [path] } }); } catch { /* Owner can remove an orphan through Storage. */ }
          throw error;
        }
        $('#upload-pdf').value = ''; await refresh(); feedback('#upload-message', 'PDF uploaded to private storage. You can now approve access.');
      }, '#upload-message');
    });
    $('#catalog-form').addEventListener('submit', event => {
      event.preventDefault();
      busy(event.submitter, async () => {
        const form = new FormData(event.target);
        await api('/rest/v1/document_catalog', { method: 'POST', json: { id: form.get('id'), title: form.get('title'), category: form.get('category'), year: Number(form.get('year')), description: form.get('description'), published: true } });
        event.target.reset(); $('#catalog-year').value = new Date().getFullYear(); await refresh(); feedback('#catalog-message', 'Public catalog entry added. Upload its PDF in Private files.');
      }, '#catalog-message');
    });
  }
  refresh().catch(error => { feedback(page === 'owner' ? '#auth-message' : '#library-notice', error.message, true); $('#library-notice').textContent = 'The document library could not be reached. Please try again, or contact Rupesh directly.'; });
})();
