/* A still, usable mark without JS; interaction and motion preference take priority. */
(() => {
  const panel = document.querySelector('[data-rlk-cube]');
  if (!panel) return;
  const stage = panel.querySelector('.rlk-cube-stage');
  const object = panel.querySelector('.rlk-cube-object');
  const colours = {
    research: [36, 60, 82],   // Rupesh — #243c52
    learning: [19, 118, 109], // Lal — #13766d
    knowledge: [116, 81, 165] // Karn — #7451a5
  };
  function shade(rgb, light) {
    return `rgb(${rgb.map(channel => Math.round(light > 1 ? channel + (255 - channel) * (light - 1) : channel * light)).join(', ')})`;
  }
  // Shared cylinders carry the colours of their two neighbouring faces.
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
        const light = [.76, .94, 1.16, 1.25, 1.12, .92, .72, .53, .4, .33, .3, .37, .48, .6, .7, .76];
        for (let side = 0; side < 16; side++) {
          const facet = document.createElement('span');
          facet.className = 'rlk-cell-bond-facet';
          facet.style.setProperty('--facet-angle', `${side * 22.5}deg`);
          const theta = side * Math.PI / 8;
          const a = Math.cos(theta) * first;
          const b = Math.sin(theta) * second;
          const material = axis === 'x' ? (a >= b ? 'learning' : 'research')
            : axis === 'y' ? (a >= b ? 'knowledge' : 'research')
            : (a >= -b ? 'knowledge' : 'learning');
          facet.dataset.material = material;
          facet.style.setProperty('--facet-colour', shade(colours[material], light[side]));
          bond.appendChild(facet);
        }
        frame.appendChild(bond);
      }
    }
  }
  object.appendChild(frame);
  // A white front with closely spaced coloured depth slices creates a solid, raised glyph.
  panel.querySelectorAll('.rlk-cube-letter').forEach(letter => {
    const text = letter.textContent;
    const material = letter.closest('.rlk-cube-research') ? 'research'
      : letter.closest('.rlk-cube-learning') ? 'learning' : 'knowledge';
    letter.textContent = '';
    const front = document.createElement('span');
    front.className = 'rlk-letter-front';
    front.textContent = text;
    letter.appendChild(front);
    for (let layer = 1; layer <= 24; layer++) {
      const slice = document.createElement('span');
      slice.className = 'rlk-letter-layer';
      slice.setAttribute('aria-hidden', 'true');
      slice.textContent = text;
      slice.style.setProperty('--layer-step', layer / 24);
      slice.style.color = shade(colours[material], .88 - layer / 24 * .44);
      letter.appendChild(slice);
    }
  });
  // Give every photograph the same local reading rotation as its raised label.
  panel.querySelectorAll('.rlk-cube-photo').forEach(photo => {
    const reading = document.createElement('span');
    reading.className = 'rlk-photo-reading';
    reading.append(...photo.childNodes);
    photo.appendChild(reading);
  });
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const canOrient = typeof DOMMatrix !== 'undefined';
  const faces = [...panel.querySelectorAll('.rlk-cube-face')].map(node => ({ node, matrix: null, material: node.classList.contains('rlk-cube-front') ? 'research' : node.classList.contains('rlk-cube-top') ? 'learning' : node.classList.contains('rlk-cube-right') ? 'knowledge' : null }));
  // The same three readable views repeat; no inverted faces or full-turn jumps.
  const poses = [[-18, -24], [-68, -24], [-18, -72]];
  const cycle = 24000;
  let perspective = 1100;
  let elapsed = 0;
  let previousTime = null;
  let frameId = 0;
  let hovered = false;
  let inView = !('IntersectionObserver' in window);
  function refreshGeometry() {
    if (!canOrient) return;
    perspective = parseFloat(getComputedStyle(stage).perspective) || 1100;
    faces.forEach(face => { face.matrix = new DOMMatrix(getComputedStyle(face.node).transform); });
  }
  function poseAt(time) {
    const phase = ((time % cycle) / cycle) * poses.length;
    const index = Math.floor(phase);
    const progress = Math.max(0, Math.min(1, (phase - index - .55) / .45));
    // Zero velocity and acceleration at each end keeps holds and turns smooth.
    const ease = progress ** 3 * (progress * (progress * 6 - 15) + 10);
    const from = poses[index], to = poses[(index + 1) % poses.length];
    return from.map((value, axis) => value + (to[axis] - value) * ease);
  }
  function paint() {
    if (!canOrient) return;
    const [pitch, yaw] = poseAt(elapsed);
    const rotation = new DOMMatrix().rotateSelf(pitch, 0, 0).rotateSelf(0, yaw, 0);
    // Geometry, atoms, photographs and labels update together in a single paint.
    object.style.transform = `rotateX(${pitch}deg) rotateY(${yaw}deg)`;
    panel.style.setProperty('--cube-pitch', `${pitch}deg`);
    panel.style.setProperty('--cube-yaw', `${yaw}deg`);
    const weights = [];
    faces.forEach(({ node, matrix, material }) => {
      const m = rotation.multiply(matrix);
      if (material) weights.push({ rgb: colours[material], weight: Math.max(0, m.m33) ** 8 });
      const distance = 1 - m.m43 / perspective;
      const ux = m.m11 * distance + m.m41 * m.m13 / perspective;
      const uy = m.m12 * distance + m.m42 * m.m13 / perspective;
      const vx = m.m21 * distance + m.m41 * m.m23 / perspective;
      const vy = m.m22 * distance + m.m42 * m.m23 / perspective;
      let angle = Math.atan2(vx, ux);
      if (-Math.sin(angle) * uy + Math.cos(angle) * vy < 0) angle += Math.PI;
      node.style.setProperty('--reading-angle', `${angle}rad`);
    });
    const total = weights.reduce((sum, item) => sum + item.weight, 0) || 1;
    const nodeColour = [0, 1, 2].map(channel => Math.round(weights.reduce((sum, item) => sum + item.rgb[channel] * item.weight, 0) / total));
    panel.style.setProperty('--node-colour', `rgb(${nodeColour.join(', ')})`);
  }
  function tick(time) {
    frameId = 0;
    if (panel.dataset.cubeState !== 'running') return;
    if (previousTime !== null) elapsed += Math.min(100, Math.max(0, time - previousTime));
    previousTime = time;
    paint();
    frameId = requestAnimationFrame(tick);
  }
  function update() {
    // Touch focus can persist after Back; only keyboard focus should hold rotation.
    const focused = panel.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
    const running = canOrient && !preference.matches && !hovered && !focused && inView && !document.hidden;
    panel.dataset.cubeState = running ? 'running' : 'paused';
    if (running && !frameId) {
      previousTime = null;
      frameId = requestAnimationFrame(tick);
    } else if (!running) {
      cancelAnimationFrame(frameId);
      frameId = 0;
      previousTime = null;
    }
  }
  function resize() { refreshGeometry(); paint(); }
  panel.dataset.cubeReady = '';
  resize();
  addEventListener('resize', resize);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
  stage.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') { hovered = true; update(); }
  });
  stage.addEventListener('pointerleave', () => { hovered = false; update(); });
  panel.addEventListener('focusin', update);
  panel.addEventListener('focusout', () => setTimeout(update, 0));
  document.addEventListener('visibilitychange', update);
  addEventListener('pageshow', update);
  if (preference.addEventListener) preference.addEventListener('change', update);
  else preference.addListener(update);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    }, { threshold: .15 }).observe(stage);
  }
  update();
})();
