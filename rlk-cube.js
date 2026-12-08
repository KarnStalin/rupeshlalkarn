/* A still, usable mark without JS; interaction and motion preference take priority. */
(() => {
  const panel = document.querySelector('[data-rlk-cube]');
  if (!panel) return;
  const stage = panel.querySelector('.rlk-cube-stage');
  const button = panel.querySelector('[data-cube-toggle]');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = preference.matches;
  let hovered = false;
  let inView = true;
  function update() {
    const interacting = panel.contains(document.activeElement) || hovered;
    panel.dataset.cubeState = !paused && !interacting && inView && !document.hidden ? 'running' : 'paused';
    button.textContent = paused ? 'Play rotation' : 'Pause rotation';
    button.setAttribute('aria-pressed', String(paused));
  }
  button.hidden = false;
  panel.dataset.cubeReady = '';
  button.addEventListener('click', () => { paused = !paused; update(); });
  stage.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') { hovered = true; update(); } });
  stage.addEventListener('pointerleave', () => { hovered = false; update(); });
  panel.addEventListener('focusin', update);
  panel.addEventListener('focusout', () => queueMicrotask(update));
  document.addEventListener('visibilitychange', update);
  preference.addEventListener('change', () => { paused = preference.matches; update(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; update(); }, { threshold: .1 }).observe(panel);
  }
  update();
})();
