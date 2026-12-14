/* Progressive enhancement: the image links also work without JavaScript. */
(() => {
  const gallery = document.querySelector('[data-graduation-gallery]');
  if (!gallery) return;
  const tabs = [...document.querySelectorAll('.academic-tabs [role="tab"]')];
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
  function activate(tab, writeHash = false) {
    tabs.forEach((item, index) => {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
      panels[index].hidden = !selected;
    });
    if (writeHash) {
      const url = new URL(location.href);
      url.hash = tab.getAttribute('aria-controls') === 'graduation' ? 'graduation' : 'education';
      history.replaceState(history.state, '', url);
    }
  }
  function revealHash() {
    let target;
    try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); }
    catch { return; }
    if (!target) return;
    const index = panels.findIndex(panel => panel.contains(target));
    if (index < 0) return;
    activate(tabs[index]);
    requestAnimationFrame(() => target.scrollIntoView({ block: 'start', behavior: 'instant' }));
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab, true));
    tab.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault();
      activate(tabs[next], true);
      tabs[next].focus();
    });
  });
  revealHash();
  addEventListener('hashchange', revealHash);
  if (typeof HTMLDialogElement === 'undefined') return;
  const links = [...gallery.querySelectorAll('[data-graduation-photo]')];
  if (!links.length) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'graduation-viewer';
  dialog.setAttribute('aria-labelledby', 'graduation-viewer-title');
  dialog.innerHTML = `
    <div class="graduation-viewer-top">
      <h2 class="graduation-viewer-title" id="graduation-viewer-title">Graduation Photos</h2>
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
  let opener = null;
  function show(index) {
    current = (index + links.length) % links.length;
    const link = links[current];
    image.alt = link.querySelector('img').alt;
    image.src = link.href;
    const label = link.closest('figure').querySelector('figcaption').textContent.trim();
    caption.textContent = `${current + 1} / ${links.length} · ${label}`;
  }
  links.forEach((link, index) => {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      show(index);
      dialog.showModal();
      document.documentElement.classList.add('graduation-viewer-open');
    });
  });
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
    if (opener) opener.focus({ preventScroll: true });
  });
})();
