/* A still, usable mark without JS; interaction and motion preference take priority. */
(() => {
  // Reuse the same six faces and interaction code for the compact site identity.
  if (!document.querySelector('[data-rlk-cube]')) {
    const brand = document.querySelector('[data-rlk-header] .rlk-brand');
    if (brand) {
      const group = document.createElement('div');
      group.className = 'rlk-brand-group';
      brand.before(group); group.appendChild(brand);
      const compact = document.createElement('nav');
      compact.className = 'rlk-cube-nav rlk-cube-mini notranslate';
      compact.setAttribute('data-rlk-cube', '');
      compact.setAttribute('translate', 'no'); compact.lang = 'en';
      compact.setAttribute('aria-label', 'Research, Learning and Knowledge cube');
      const photos = {
        research: ['R', 'Research', 'research.html', 'image-previews/crystal.webp'],
        learning: ['L', 'Learning', 'experience.html#teaching-experience', 'undergraduate-project-presentation.jpg'],
        knowledge: ['K', 'Knowledge', 'publications.html', 'Knowledge.jpg']
      };
      const sides = [['front','research','(1 0 0)'], ['top','learning','(0 1 0)'], ['right','knowledge','(0 0 1)'],
        ['back','research','(1̅ 0 0)'], ['left','knowledge','(0 0 1̅)'], ['bottom','learning','(0 1̅ 0)']];
      compact.innerHTML = `<div class="rlk-cube-stage"><div class="rlk-cube-object">${sides.map(([side,material,plane]) => {
        const [letter,label,href,src] = photos[material];
        return `<a class="rlk-cube-face rlk-cube-${side} rlk-cube-${material}" href="${href}" aria-label="${letter} — ${label}">
          <span class="rlk-cube-photo"><img class="rlk-cube-image" src="${src}" alt="" decoding="async"></span>
          <span class="rlk-face-reading"><span class="rlk-cube-letter">${letter}</span><span class="rlk-cube-label">${label}</span><span class="rlk-plane-index">${plane}</span></span></a>`;
      }).join('')}${[-1,1].flatMap(x=>[-1,1].flatMap(y=>[-1,1].map(z=>`<span class="rlk-cube-node" style="--x:${x};--y:${y};--z:${z}" aria-hidden="true"></span>`))).join('')}</div></div>`;
      group.appendChild(compact);
    }
  }
  document.querySelectorAll('[data-rlk-cube]').forEach(initializeCube);
  function initializeCube(panel) {
    if (panel.hasAttribute('data-cube-ready')) return;
    const stage = panel.querySelector('.rlk-cube-stage');
    const object = panel.querySelector('.rlk-cube-object');
    const frameCanvas = document.createElement('canvas');
    frameCanvas.className = 'rlk-cube-frame'; frameCanvas.setAttribute('aria-hidden', 'true');
    let frameContext; try { frameContext = frameCanvas.getContext('2d'); } catch {}
    const cameraFrame = frameContext && window.RLKCubeGeometry;
    if (cameraFrame) { stage.appendChild(frameCanvas); panel.dataset.cubeFrame = 'canvas'; }
    const materials = ['research', 'learning', 'knowledge'];
    const colours = Object.fromEntries(materials.map(material => {
      const name = document.querySelector(`.identity-${material}`);
      const fallback = { research: '#1557d2', learning: '#008575', knowledge: '#7c3dd4' };
      return [material, name ? getComputedStyle(name).color : fallback[material]];
    }));
    materials.forEach(material => {
      panel.querySelectorAll(`.rlk-cube-${material}`).forEach(face => {
        face.style.setProperty('--cube-ink', colours[material]);
      });
    });
    // A single camera-space frame avoids thin CSS facet seams and corner overlaps on mobile.
    if (!cameraFrame) {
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
    }
    // Give every photograph the same local reading rotation as its raised label.
    panel.querySelectorAll('.rlk-cube-photo').forEach(photo => {
      const reading = document.createElement('span');
      reading.className = 'rlk-photo-reading';
      reading.append(...photo.childNodes);
      photo.appendChild(reading);
    });
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const canOrient = typeof DOMMatrix !== 'undefined';
    const faces = [...panel.querySelectorAll('.rlk-cube-face')].map(node => ({ node, matrix: null, material: materials.find(material => node.classList.contains(`rlk-cube-${material}`)) }));
    // The same three readable views repeat; no inverted faces or full-turn jumps.
    const poses = [[-18, -24], [-68, -24], [-18, -72]];
    const cycle = 24000;
    let perspective = 1100;
    let halfSize = 0;
    let bondDiameter = 12, atomSize = 28, frameWidth = 0, frameHeight = 0, frameRatio = 1;
    let elapsed = 0;
    let previousTime = null;
    let frameId = 0;
    let currentMaterial = null;
    let hovered = false;
    let inView = !('IntersectionObserver' in window);
    let manualPose = null;
    let pointer = null;
    let suppressClick = false;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const wrapAngle = value => ((value + 180) % 360 + 360) % 360 - 180;
    function refreshGeometry() {
      if (!canOrient) return;
      perspective = parseFloat(getComputedStyle(stage).perspective) || 1100;
      // Reserve room for every corner at any drag angle, including perspective.
      stage.style.removeProperty('--cube-size'); stage.style.removeProperty('--cube-half');
      const preferredSize = parseFloat(getComputedStyle(object).width);
      bondDiameter = parseFloat(getComputedStyle(panel).getPropertyValue('--bond-diameter')) || 12;
      atomSize = parseFloat(getComputedStyle(panel.querySelector('.rlk-cube-node')).getPropertyValue('--atom-size')) || 28;
      frameWidth = stage.clientWidth; frameHeight = stage.clientHeight;
      if (!frameWidth || !frameHeight) return;
      const padding = panel.classList.contains('rlk-cube-mini') ? 4 : 10;
      const bound = Math.min(frameWidth, frameHeight) / 2 - padding;
      const radius = bound * perspective / Math.hypot(perspective, bound);
      const fittedSize = Math.max(24, Math.floor(Math.min(preferredSize, (radius - atomSize / 2) * 2 / Math.sqrt(3))));
      stage.style.setProperty('--cube-size', `${fittedSize}px`);
      stage.style.setProperty('--cube-half', 'calc(var(--cube-size) / 2)');
      halfSize = fittedSize / 2;
      frameRatio = Math.min(devicePixelRatio || 1, 3);
      if (cameraFrame) { frameCanvas.width = Math.round(frameWidth * frameRatio); frameCanvas.height = Math.round(frameHeight * frameRatio); }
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
    function drawFrame(rotation) {
      if (!cameraFrame || !frameWidth || !frameHeight) return;
      const matrix = ['m11','m12','m13','m21','m22','m23','m31','m32','m33'].map(key=>rotation[key]);
      const geometry = cameraFrame.projectFrame({ rotation:matrix, half:halfSize, perspective, width:frameWidth, height:frameHeight, bondDiameter, atomSize });
      frameContext.setTransform(frameRatio,0,0,frameRatio,0,0); frameContext.clearRect(0,0,frameWidth,frameHeight);
      frameContext.lineCap = 'round';
      const clipFaces = faces => {
        for (const face of faces) {
          frameContext.beginPath(); frameContext.rect(0,0,frameWidth,frameHeight);
          face.points.forEach((point,index)=>index ? frameContext.lineTo(point.x,point.y) : frameContext.moveTo(point.x,point.y));
          frameContext.closePath(); frameContext.clip('evenodd');
        }
      };
      const pieces = [...geometry.edges.map(edge=>({edge,z:edge.z})), ...geometry.nodes.map(node=>({node,z:node.z+atomSize/2}))].sort((a,b)=>a.z-b.z);
      for (const piece of pieces) {
        frameContext.save();
        if (piece.edge) {
          const { a,b,width,axis }=piece.edge, dx=b.x-a.x, dy=b.y-a.y, length=Math.hypot(dx,dy);
          if (length<.1) { frameContext.restore(); continue; }
          clipFaces(geometry.faces.filter(face=>face.axis===axis || a.signs[face.axis]!==face.sign));
          // A tube ends under its own corner balls, regardless of depth ordering.
          for (const end of [a,b]) {
            frameContext.beginPath(); frameContext.rect(0,0,frameWidth,frameHeight);
            frameContext.moveTo(end.x+end.radius*.96,end.y); frameContext.arc(end.x,end.y,end.radius*.96,0,Math.PI*2);
            frameContext.clip('evenodd');
          }
          const nx=-dy/length*width/2, ny=dx/length*width/2, x=(a.x+b.x)/2, y=(a.y+b.y)/2;
          const silver=frameContext.createLinearGradient(x-nx,y-ny,x+nx,y+ny);
          for (const [stop,color] of [[0,'#adb5bd'],[.2,'#e5e9ed'],[.4,'#ffffff'],[.6,'#e0e5ea'],[1,'#b7c0c8']]) silver.addColorStop(stop,color);
          frameContext.strokeStyle=silver; frameContext.lineWidth=width;
          frameContext.beginPath(); frameContext.moveTo(a.x,a.y); frameContext.lineTo(b.x,b.y); frameContext.stroke();
        } else {
          const node=piece.node, r=node.radius;
          clipFaces(geometry.faces.filter(face=>node.signs[face.axis]!==face.sign));
          const ball=frameContext.createRadialGradient(node.x-r*.3,node.y-r*.35,r*.05,node.x,node.y,r);
          for (const [stop,color] of [[0,'#adb0b3'],[.3,'#74777a'],[.7,'#505458'],[1,'#3d4145']]) ball.addColorStop(stop,color);
          frameContext.shadowColor='#14263830'; frameContext.shadowBlur=3; frameContext.shadowOffsetY=2;
          frameContext.fillStyle=ball; frameContext.beginPath(); frameContext.arc(node.x,node.y,r,0,Math.PI*2); frameContext.fill();
        }
        frameContext.restore();
      }
    }
    function paint() {
      if (!canOrient) return;
      const automatic = motionAt(elapsed);
      const { pitch, yaw } = manualPose || automatic;
      const rotation = new DOMMatrix().rotateSelf(pitch, 0, 0).rotateSelf(0, yaw, 0);
      // Geometry, atoms, photographs and labels update together in a single paint.
      object.style.transform = `rotateX(${pitch}deg) rotateY(${yaw}deg)`;
      panel.style.setProperty('--cube-pitch', `${pitch}deg`);
      panel.style.setProperty('--cube-yaw', `${yaw}deg`);
      const inspecting = manualPose || hovered || preference.matches
        || (panel.contains(document.activeElement) && document.activeElement.matches(':focus-visible'));
      const leading = inspecting ? faces.reduce((best, face) => {
        const facing = rotation.multiply(face.matrix).m33;
        return !best || facing > best.facing ? { face, facing } : best;
      }, null) : null;
      const featured = leading ? leading.face.material : materials[automatic.progress < .5 ? automatic.index : (automatic.index + 1) % materials.length];
      if (featured !== currentMaterial) {
        currentMaterial = featured;
        panel.dataset.featuredFace = featured;
      }
      faces.forEach(({ node, matrix, material }) => {
        const m = rotation.multiply(matrix);
        // A nearly edge-on face has no room for readable text inside its frame.
        const facing = m.m33 - halfSize / perspective;
        const visible = facing > .001;
        node.style.visibility = visible ? 'visible' : 'hidden';
        node.setAttribute('aria-hidden', String(!visible)); node.tabIndex = visible ? 0 : -1;
        const readability = Math.max(0, Math.min(1, (facing - .06) / .10, (m.m33 - .20) / .12));
        node.style.setProperty('--face-readability', readability);
        // The forward-facing lettering stays raised when the visitor inspects or turns
        // the cube. Use the face normal, not its perspective-adjusted readability:
        // subtracting the half-size previously erased the lift at ordinary angles.
        const approach = clamp((m.m33 - .45) / .45, 0, 1);
        const inspectionLift = approach * approach * (3 - 2 * approach);
        const lift = inspecting ? inspectionLift
          : (material === materials[automatic.index] && facing > 0 ? automatic.pop : 0);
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
      drawFrame(rotation);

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
      const running = canOrient && !manualPose && !pointer && !preference.matches && !hovered && !focused && inView && !document.hidden;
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
    panel.dataset.cubeControl = 'automatic';
    resize();
    if (canOrient) {
      stage.tabIndex = 0;
      stage.setAttribute('role', 'group');
      stage.setAttribute('aria-label', 'Interactive RLK cube. Drag to rotate, or use the arrow keys. Home resets the view. Select a face to explore.');
      stage.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight Home');
      stage.title = 'Drag to rotate. Arrow keys turn the cube; Home resets the view. Click a face to explore.';
      stage.addEventListener('dragstart', event => event.preventDefault());
      stage.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || pointer) return;
        if (event.pointerType === 'touch' && !event.target.closest('.rlk-cube-object')) return;
        suppressClick = false;
        const pose = manualPose || motionAt(elapsed);
        pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, pitch: pose.pitch, yaw: pose.yaw, moved: false };
        update();
      });
      stage.addEventListener('pointermove', event => {
        if (!pointer || event.pointerId !== pointer.id) return;
        const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
        if (!pointer.moved && Math.hypot(dx, dy) < 6) return;
        if (!pointer.moved) {
          pointer.moved = true;
          suppressClick = true;
          stage.setPointerCapture(event.pointerId);
          panel.dataset.cubeControl = 'manual';
          panel.dataset.cubeDragging = '';
        }
        event.preventDefault();
        const sensitivity = 140 / Math.max(174, halfSize * 2);
        manualPose = { pitch: clamp(pointer.pitch - dy * sensitivity, -80, 80), yaw: wrapAngle(pointer.yaw + dx * sensitivity) };
        paint();
      });
      const endPointer = event => {
        if (!pointer || event.pointerId !== pointer.id) return;
        const id = pointer.id;
        pointer = null;
        delete panel.dataset.cubeDragging;
        if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
        update();
      };
      stage.addEventListener('pointerup', endPointer);
      stage.addEventListener('pointercancel', event => { suppressClick = false; endPointer(event); });
      stage.addEventListener('lostpointercapture', event => {
        if (event.target === stage) endPointer(event);
      });
      // A release outside the stage must never leave the automatic animation stuck.
      window.addEventListener('pointerup', endPointer);
      window.addEventListener('pointercancel', endPointer);
      window.addEventListener('blur', () => {
        if (pointer) endPointer({ pointerId: pointer.id });
      });
      stage.addEventListener('click', event => {
        if (suppressClick && event.detail !== 0) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      }, true);
      stage.addEventListener('keydown', event => {
        if (event.target !== stage || event.altKey || event.ctrlKey || event.metaKey) return;
        const turns = { ArrowLeft: [0, -12], ArrowRight: [0, 12], ArrowUp: [-12, 0], ArrowDown: [12, 0] };
        if (!turns[event.key] && event.key !== 'Home') return;
        event.preventDefault();
        const pose = manualPose || motionAt(elapsed);
        const [dp, dy] = turns[event.key] || [0, 0];
        manualPose = event.key === 'Home' ? { pitch: poses[0][0], yaw: poses[0][1] }
          : { pitch: clamp(pose.pitch + dp, -80, 80), yaw: wrapAngle(pose.yaw + dy) };
        panel.dataset.cubeControl = 'manual';
        paint();
        update();
      });
    }
    addEventListener('resize', resize);
    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
    stage.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse') { hovered = true; paint(); update(); }
    });
    stage.addEventListener('pointerleave', () => { hovered = false; paint(); update(); });
    const updateFocus = () => { paint(); update(); };
    panel.addEventListener('focusin', updateFocus);
    panel.addEventListener('focusout', () => setTimeout(updateFocus, 0));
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
  }
})();
