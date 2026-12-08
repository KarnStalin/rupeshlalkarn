/* A still, usable mark without JS; interaction and motion preference take priority. */
(() => {
  const panel = document.querySelector('[data-rlk-cube]');
  if (!panel) return;
  const stage = panel.querySelector('.rlk-cube-stage');
  const object = panel.querySelector('.rlk-cube-object');
  // Four parallel edges per axis. Sixteen shaded facets give each edge a round profile.
  const frame = document.createDocumentFragment();
  for (const axis of ['x', 'y', 'z']) {
    for (const first of [-1, 1]) {
      for (const second of [-1, 1]) {
        const bond = document.createElement('span');
        bond.className = `rlk-cell-bond rlk-cell-bond-${axis}`;
        bond.setAttribute('aria-hidden', 'true');
        bond.style.setProperty('--bond-first', first);
        bond.style.setProperty('--bond-second', second);
        const shades = ['#9eb8cd', '#bed1df', '#d6e4ee', '#b9cdda', '#95afc5', '#7393ac', '#52758f', '#3b5e79', '#28475f', '#203d55', '#19364e', '#264660', '#365a75', '#547993', '#7697b1', '#8ca9c0'];
        for (let side = 0; side < 16; side++) {
          const facet = document.createElement('span');
          facet.className = 'rlk-cell-bond-facet';
          facet.style.setProperty('--facet-angle', `${side * 22.5}deg`);
          facet.style.setProperty('--facet-colour', shades[side]);
          bond.appendChild(facet);
        }
        frame.appendChild(bond);
      }
    }
  }
  object.appendChild(frame);
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  let hovered = false;
  let inView = true;
  function update() {
    const focused = panel.contains(document.activeElement);
    panel.dataset.cubeFocused = String(focused && document.activeElement.matches(':focus-visible'));
    const interacting = focused || hovered;
    panel.dataset.cubeState = !preference.matches && !interacting && inView && !document.hidden ? 'running' : 'paused';
  }
  panel.dataset.cubeReady = '';
  stage.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') { hovered = true; update(); } });
  stage.addEventListener('pointerleave', () => { hovered = false; update(); });
  panel.addEventListener('focusin', update);
  panel.addEventListener('focusout', () => queueMicrotask(update));
  document.addEventListener('visibilitychange', update);
  preference.addEventListener('change', update);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; update(); }, { threshold: .1 }).observe(panel);
  }
  update();
})();
