/* A still, usable mark without JS; interaction and motion preference take priority. */
(() => {
  const panel = document.querySelector('[data-rlk-cube]');
  if (!panel) return;
  const stage = panel.querySelector('.rlk-cube-stage');
  const object = panel.querySelector('.rlk-cube-object');
  const materials = ['research', 'learning', 'knowledge'];
  const colours = Object.fromEntries(materials.map(material => {
    const name = document.querySelector(`.identity-${material}`);
    const fallback = { research: '#243c52', learning: '#13766d', knowledge: '#7451a5' };
    return [material, name ? getComputedStyle(name).color : fallback[material]];
  }));
  materials.forEach(material => {
    panel.querySelectorAll(`.rlk-cube-${material}`).forEach(face => {
      face.style.setProperty('--cube-ink', colours[material]);
    });
  });
  // Silver edges keep a neutral metallic finish throughout the rotation.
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
        const light = [.92, 1.08, 1.45, 1.62, 1.18, .98, .92, .88, .84, .80, .82, .85, .88, .90, .92, .92];
        for (let side = 0; side < 16; side++) {
          const facet = document.createElement('span');
          facet.className = 'rlk-cell-bond-facet';
          facet.style.setProperty('--facet-angle', `${side * 22.5}deg`);
          const amount = light[side];
          const lighting = amount > 1 ? `rgba(255,255,255,${amount - 1})` : `rgba(0,0,0,${1 - amount})`;
          facet.style.setProperty('--facet-lighting', lighting);
          bond.appendChild(facet);
        }
        frame.appendChild(bond);
      }
    }
  }
  object.appendChild(frame);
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
  let halfSize = 0;
  let elapsed = 0;
  let previousTime = null;
  let frameId = 0;
  let currentMaterial = null;
  let hovered = false;
  let inView = !('IntersectionObserver' in window);
  function refreshGeometry() {
    if (!canOrient) return;
    perspective = parseFloat(getComputedStyle(stage).perspective) || 1100;
    halfSize = object.offsetWidth / 2;
    faces.forEach(face => { face.matrix = new DOMMatrix(getComputedStyle(face.node).transform); });
  }
  function motionAt(time) {
    const phase = ((time % cycle) / cycle) * poses.length;
    const index = Math.floor(phase);
    const progress = Math.max(0, Math.min(1, (phase - index - .55) / .45));
    // Zero velocity and acceleration at each end keeps holds and turns smooth.
    const ease = progress ** 3 * (progress * (progress * 6 - 15) + 10);
    const from = poses[index], to = poses[(index + 1) % poses.length];
    const [pitch, yaw] = from.map((value, axis) => value + (to[axis] - value) * ease);
    const within = phase - index;
    const smooth = value => {
      const t = Math.max(0, Math.min(1, value));
      return t * t * (3 - 2 * t);
    };
    // A single glyph approaches the reader, holds, then withdraws before the turn.
    const pop = within < .15 ? smooth(within / .15)
      : within < .38 ? 1 : 1 - smooth((within - .38) / .17);
    return { pitch, yaw, index, progress, pop };

  }
  function paint() {
    if (!canOrient) return;
    const { pitch, yaw, index, progress, pop } = motionAt(elapsed);
    const rotation = new DOMMatrix().rotateSelf(pitch, 0, 0).rotateSelf(0, yaw, 0);
    // Geometry, atoms, photographs and labels update together in a single paint.
    object.style.transform = `rotateX(${pitch}deg) rotateY(${yaw}deg)`;
    panel.style.setProperty('--cube-pitch', `${pitch}deg`);
    panel.style.setProperty('--cube-yaw', `${yaw}deg`);
    const featured = materials[progress < .5 ? index : (index + 1) % materials.length];
    if (featured !== currentMaterial) {
      currentMaterial = featured;
      panel.dataset.featuredFace = featured;
    }
    faces.forEach(({ node, matrix, material }) => {
      const m = rotation.multiply(matrix);
      // A nearly edge-on face has no room for readable text inside its frame.
      const facing = m.m33 - halfSize / perspective;
      const readability = Math.max(0, Math.min(1, (facing - .06) / .10));
      node.style.setProperty('--face-readability', readability);
      const lift = preference.matches ? (material === featured ? .45 : 0) : (material === materials[index] ? pop : 0);
      node.style.setProperty('--letter-pop', lift);
      const distance = 1 - m.m43 / perspective;
      const ux = m.m11 * distance + m.m41 * m.m13 / perspective;
      const uy = m.m12 * distance + m.m42 * m.m13 / perspective;
      const vx = m.m21 * distance + m.m41 * m.m23 / perspective;
      const vy = m.m22 * distance + m.m42 * m.m23 / perspective;
      let angle = Math.atan2(vx, ux);
      if (-Math.sin(angle) * uy + Math.cos(angle) * vy < 0) angle += Math.PI;
      node.style.setProperty('--reading-angle', `${angle}rad`);
      // Lift toward the viewer, rather than sliding sideways along a tilted face.
      const cosine = Math.cos(angle), sine = Math.sin(angle);
      node.style.setProperty('--pop-x', m.m13 * cosine + m.m23 * sine);
      node.style.setProperty('--pop-y', -m.m13 * sine + m.m23 * cosine);
      node.style.setProperty('--pop-z', m.m33);
    });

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
  const changePreference = () => { paint(); update(); };
  if (preference.addEventListener) preference.addEventListener('change', changePreference);
  else preference.addListener(changePreference);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    }, { threshold: .15 }).observe(stage);
  }
  update();
})();
