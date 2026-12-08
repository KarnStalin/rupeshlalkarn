/* A still, usable mark without JS; interaction and motion preference take priority. */
(() => {
  const panel = document.querySelector('[data-rlk-cube]');
  if (!panel) return;
  const stage = panel.querySelector('.rlk-cube-stage');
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
