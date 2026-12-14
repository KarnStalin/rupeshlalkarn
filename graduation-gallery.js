/* Degree-entry photo collections share a viewer; photographs stay hidden on the page. */
(() => {
  if (typeof HTMLDialogElement === 'undefined') return;
  const collections = [...document.querySelectorAll('[data-photo-gallery]')].map(node => ({
    node,
    title: node.dataset.galleryTitle,
    returnId: node.dataset.returnId,
    links: [...node.querySelectorAll('[data-graduation-photo], [data-degree-photo]')],
    openers: [...document.querySelectorAll(`[data-photo-gallery-open="${node.id}"]`)]
  })).filter(collection => collection.links.length && collection.openers.length);
  if (!collections.length) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'degree-photo-viewer';
  dialog.className = 'graduation-viewer';
  dialog.setAttribute('aria-labelledby', 'degree-photo-viewer-title');
  dialog.innerHTML = `
    <div class="graduation-viewer-top">
      <h2 class="graduation-viewer-title" id="degree-photo-viewer-title"></h2>
      <button type="button" data-viewer-close autofocus>Close</button>
    </div>
    <figure>
      <div class="graduation-viewer-stage">
        <img alt="">
        <button type="button" class="graduation-viewer-arrow graduation-viewer-previous" data-viewer-previous aria-label="Previous photo" title="Previous photo">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m15 5-7 7 7 7"/></svg>
        </button>
        <button type="button" class="graduation-viewer-arrow graduation-viewer-next" data-viewer-next aria-label="Next photo" title="Next photo">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7"/></svg>
        </button>
      </div>
      <figcaption aria-live="polite"></figcaption>
    </figure>`;
  document.body.appendChild(dialog);
  const image = dialog.querySelector('img');
  const caption = dialog.querySelector('figcaption');
  const title = dialog.querySelector('h2');
  let active = collections[0];
  let current = 0;
  let opener = active.openers[0];
  function show(index) {
    current = (index + active.links.length) % active.links.length;
    const link = active.links[current];
    const source = link.querySelector('img');
    image.alt = source.alt;
    image.width = 1440;
    image.height = Math.round(1440 * Number(source.getAttribute('height')) / Number(source.getAttribute('width')));
    image.src = link.href;
    caption.textContent = `${current + 1} / ${active.links.length} · ${link.closest('figure').querySelector('figcaption').textContent.trim()}`;
  }
  function open(collection, index, trigger = collection.openers[0]) {
    active = collection;
    opener = trigger;
    title.textContent = active.title;
    show(index);
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add('graduation-viewer-open');
  }
  function bind(link, collection, index, trigger) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.setAttribute('aria-controls', dialog.id);
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(collection, index, trigger);
    });
  }
  collections.forEach(collection => {
    collection.openers.forEach(link => bind(link, collection, 0, link));
    collection.links.forEach((link, index) => bind(link, collection, index, collection.openers[0]));
  });
  function hashTarget() {
    try { return document.getElementById(decodeURIComponent(location.hash.slice(1))); }
    catch { return null; }
  }
  function openHash() {
    const target = hashTarget();
    const collection = target && collections.find(item => item.node.contains(target));
    if (collection) {
      const index = collection.links.findIndex(link => link.closest('figure').contains(target));
      open(collection, index < 0 ? 0 : index);
    } else if (dialog.open) dialog.close();
  }
  dialog.querySelector('[data-viewer-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-viewer-previous]').addEventListener('click', () => show(current - 1));
  dialog.querySelector('[data-viewer-next]').addEventListener('click', () => show(current + 1));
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
    if (target && collections.some(collection => collection.node.contains(target))) {
      const url = new URL(location.href);
      url.hash = active.returnId;
      history.replaceState(history.state, '', url);
    }
    opener.focus({ preventScroll: true });
  });
  openHash();
  addEventListener('hashchange', openHash);
})();
