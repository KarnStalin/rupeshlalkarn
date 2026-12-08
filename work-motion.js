/* Quiet, pausable schematic motion. No measurements or research results are used. */
((factory) => {
  const motion = factory();
  if (typeof module === "object" && module.exports) module.exports = motion;
  else motion.mount(document);
})(() => {
  function sliderCrank(angle, radius = 31, rodLength = 83) {
    if (!Number.isFinite(angle) || !(radius > 0) || !(rodLength > radius)) {
      throw new RangeError("A finite angle and rod length greater than the crank radius are required");
    }
    const pinX = 180 + radius * Math.cos(angle);
    const pinY = 175 + radius * Math.sin(angle);
    const pistonY = pinY - Math.sqrt(rodLength ** 2 - (pinX - 180) ** 2);
    return { pinX, pinY, pistonY };
  }

  function mount(doc) {
    const win = doc.defaultView;
    const preference = win.matchMedia("(prefers-reduced-motion: reduce)");
    const controls = [];
    const masters = [...doc.querySelectorAll("[data-motion-master]")];
    function updateMasters() {
      const paused = controls.length > 0 && controls.every((control) => control.isPaused());
      masters.forEach((button) => {
        button.hidden = controls.length === 0;
        button.textContent = paused ? "Play all animations" : "Pause all animations";
      });
    }
    doc.querySelectorAll("[data-work-motion]").forEach((figure) => {
      const button = figure.querySelector("[data-motion-toggle]");
      if (!button || figure.hasAttribute("data-motion-ready")) return;
      figure.setAttribute("data-motion-ready", "");
      button.hidden = false;
      let userPaused = preference.matches;
      let inView = false;
      let frame = null;
      let previousTime = null;
      let angle = 0;
      const engine = figure.dataset.workMotion === "engineering";
      const piston = figure.querySelector("[data-piston]");
      const rod = figure.querySelector("[data-connecting-rod]");
      const pin = figure.querySelector("[data-crank-pin]");
      const crank = figure.querySelector("[data-crank-arm]");

      function draw() {
        if (!engine) return;
        const geometry = sliderCrank(angle);
        piston.setAttribute("transform", `translate(0 ${geometry.pistonY})`);
        rod.setAttribute("y1", geometry.pistonY);
        rod.setAttribute("x2", geometry.pinX);
        rod.setAttribute("y2", geometry.pinY);
        pin.setAttribute("cx", geometry.pinX);
        pin.setAttribute("cy", geometry.pinY);
        crank.setAttribute("x2", geometry.pinX);
        crank.setAttribute("y2", geometry.pinY);
      }

      function tick(time) {
        if (previousTime !== null) angle += Math.min(time - previousTime, 80) / 5500 * Math.PI * 2;
        previousTime = time;
        draw();
        frame = win.requestAnimationFrame(tick);
      }

      function update() {
        const playing = !userPaused && inView && !doc.hidden;
        figure.dataset.motionPlaying = String(playing);
        button.textContent = userPaused ? "Play animation" : "Pause animation";
        if (engine && playing && frame === null) frame = win.requestAnimationFrame(tick);
        if (engine && !playing && frame !== null) {
          win.cancelAnimationFrame(frame);
          frame = null;
          previousTime = null;
        }
        updateMasters();
      }

      draw();
      button.addEventListener("click", () => { userPaused = !userPaused; update(); });
      const control = {
        figure,
        update,
        isPaused() { return userPaused; },
        pause(value) { userPaused = value; update(); },
        visible(value) { inView = value; update(); },
        preference(value) { userPaused = value; update(); }
      };
      controls.push(control);
      update();
    });

    masters.forEach((button) => button.addEventListener("click", () => {
      const shouldPause = controls.some((control) => !control.isPaused());
      controls.forEach((control) => control.pause(shouldPause));
    }));
    updateMasters();

    if ("IntersectionObserver" in win) {
      const observer = new win.IntersectionObserver((entries) => {
        entries.forEach((entry) => controls.find((control) => control.figure === entry.target)?.visible(entry.isIntersecting));
      }, { threshold: .1 });
      controls.forEach((control) => observer.observe(control.figure));
    } else controls.forEach((control) => control.visible(true));
    doc.addEventListener("visibilitychange", () => controls.forEach((control) => control.update()));
    preference.addEventListener("change", (event) => controls.forEach((control) => control.preference(event.matches)));
  }

  return { sliderCrank, mount };
});
