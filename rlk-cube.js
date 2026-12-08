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
  const canOrient = typeof DOMMatrix !== 'undefined';
  const faces = [...panel.querySelectorAll('.rlk-cube-face')].map(node => ({ node, matrix: null }));
  let perspective = 1100;
  let verticalOffset = 0;
  let lastPose = null;
  let readingFrame = 0;
  function readMatrix(node) {
    const value = getComputedStyle(node).transform;
    return new DOMMatrix(value === 'none' ? undefined : value);
  }
  function refreshReadingGeometry() {
    if (!canOrient) return;
    const style = getComputedStyle(stage);
    perspective = parseFloat(style.perspective) || 1100;
    // The object center is at 46% of the stage; perspective is centered at 50%.
    verticalOffset = -.04 * stage.getBoundingClientRect().height;
    faces.forEach(face => { face.matrix = readMatrix(face.node); });
    lastPose = null;
  }
  function orientReading() {
    if (!canOrient) return;
    const pose = getComputedStyle(object).transform;
    if (pose === lastPose) return;
    lastPose = pose;
    const rotation = new DOMMatrix(pose === 'none' ? undefined : pose);
    const updates = faces.map(face => {
      const m = rotation.multiply(face.matrix);
      // Project the face's local horizontal and vertical basis at the raised label center.
      const x = m.m41 + 20 * m.m31;
      const y = m.m42 + 20 * m.m32 + verticalOffset;
      const z = m.m43 + 20 * m.m33;
      const distance = 1 - z / perspective;
      const ux = m.m11 * distance + x * m.m13 / perspective;
      const uy = m.m12 * distance + y * m.m13 / perspective;
      const vx = m.m21 * distance + x * m.m23 / perspective;
      const vy = m.m22 * distance + y * m.m23 / perspective;
      let angle = Math.atan2(vx, ux);
      if (-Math.sin(angle) * uy + Math.cos(angle) * vy < 0) angle += Math.PI;
      return [face.node, angle];
    });
    updates.forEach(([node, angle]) => node.style.setProperty('--reading-angle', `${angle}rad`));
  }
  function followReading() {
    readingFrame = 0;
    orientReading();
    if (panel.dataset.cubeState === 'running') readingFrame = requestAnimationFrame(followReading);
  }
  function update() {
    const focused = panel.contains(document.activeElement);
    panel.dataset.cubeFocused = String(focused && document.activeElement.matches(':focus-visible'));
    const interacting = focused || hovered;
    panel.dataset.cubeState = canOrient && !preference.matches && !interacting && inView && !document.hidden ? 'running' : 'paused';
    orientReading();
    if (panel.dataset.cubeState === 'running' && !readingFrame) readingFrame = requestAnimationFrame(followReading);
    else if (panel.dataset.cubeState !== 'running' && readingFrame) { cancelAnimationFrame(readingFrame); readingFrame = 0; }
  }
  panel.dataset.cubeReady = '';
  refreshReadingGeometry();
  addEventListener('resize', () => { refreshReadingGeometry(); orientReading(); });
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
