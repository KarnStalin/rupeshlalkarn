/* The degree-entry link opens one photo at a time; source photos stay hidden. */
(() => {
  const gallery = document.querySelector('[data-graduation-gallery]');
  if (!gallery || typeof HTMLDialogElement === 'undefined') return;
  const links = [...gallery.querySelectorAll('[data-graduation-photo]')];
  const openers = [...document.querySelectorAll('[data-graduation-open]')];
  if (!links.length || !openers.length) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'graduation-viewer';
  dialog.className = 'graduation-viewer';
  dialog.setAttribute('aria-labelledby', 'graduation-viewer-title');
  dialog.innerHTML = `
    <div class="graduation-viewer-top">
      <h2 class="graduation-viewer-title" id="graduation-viewer-title">Graduation Snaps</h2>
      <button type="button" data-graduation-close autofocus>Close</button>
    </div>
    <figure>
      <img alt="" width="1440" height="1920">
      <figcaption aria-live="polite"></figcaption>
    </figure>
    <div class="graduation-viewer-controls">
      <button type="button" data-graduation-previous aria-label="Previous photo">← Previous</button>
      <button type="button" data-graduation-next aria-label="Next photo">Next →</button>
    </div>`;
  document.body.appendChild(dialog);
  const image = dialog.querySelector('img');
  const caption = dialog.querySelector('figcaption');
  let current = 0;
  let opener = openers[0];
  function show(index) {
    current = (index + links.length) % links.length;
    const link = links[current];
    image.alt = link.querySelector('img').alt;
    image.src = link.href;
    const label = link.closest('figure').querySelector('figcaption').textContent.trim();
    caption.textContent = `${current + 1} / ${links.length} · ${label}`;
  }
  function open(index, trigger = openers[0]) {
    opener = trigger;
    show(index);
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add('graduation-viewer-open');
  }
  function bind(link, index) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.setAttribute('aria-controls', dialog.id);
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(index, link.hasAttribute('data-graduation-open') ? link : openers[0]);
    });
  }
  openers.forEach(link => bind(link, 0));
  links.forEach(bind);
  function hashTarget() {
    try { return document.getElementById(decodeURIComponent(location.hash.slice(1))); }
    catch { return null; }
  }
  // Existing photo and search links open the corresponding image directly.
  function openHash() {
    const target = hashTarget();
    if (target && gallery.contains(target)) {
      const index = links.findIndex(link => link.closest('figure').contains(target));
      open(index < 0 ? 0 : index);
    } else if (dialog.open) dialog.close();
  }
  dialog.querySelector('[data-graduation-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-graduation-previous]').addEventListener('click', () => show(current - 1));
  dialog.querySelector('[data-graduation-next]').addEventListener('click', () => show(current + 1));
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      show(current + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('graduation-viewer-open');
    const target = hashTarget();
    if (target && gallery.contains(target)) {
      const url = new URL(location.href);
      url.hash = 'education';
      history.replaceState(history.state, '', url);
    }
    opener.focus({ preventScroll: true });
  });
  openHash();
  addEventListener('hashchange', openHash);
})();
