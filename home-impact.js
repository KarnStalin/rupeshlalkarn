/* Gentle entrances and reading feedback; all content stays visible without JavaScript. */
(() => {
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const targets = [...document.querySelectorAll("[data-impact-reveal]")];
  const show = (target) => { target.dataset.impactState = "visible"; };
  let observer;
  if (!preference.matches && "IntersectionObserver" in window) {
    observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) { show(entry.target); observer.unobserve(entry.target); }
      });
    }, { threshold: .08, rootMargin: "0px 0px 50px 0px" });
    targets.forEach((target) => {
      if (target.getBoundingClientRect().top < innerHeight) show(target);
      else { target.dataset.impactState = "pending"; observer.observe(target); }
    });
  }
  preference.addEventListener("change", (event) => {
    if (event.matches) { observer?.disconnect(); targets.forEach(show); }
  });
  document.addEventListener("focusin", (event) => {
    const target = event.target.closest?.("[data-impact-reveal]");
    if (target) { show(target); observer?.unobserve(target); }
  });
  const progress = document.createElement("div");
  progress.className = "impact-reading-progress";
  progress.setAttribute("aria-hidden", "true");
  document.body.appendChild(progress);
  let scheduled = false;
  function updateProgress() {
    const total = document.documentElement.scrollHeight - innerHeight;
    progress.style.transform = `scaleX(${total > 0 ? Math.min(1, Math.max(0, scrollY / total)) : 0})`;
    scheduled = false;
  }
  function schedule() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); }
  }
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule);
  addEventListener("pageshow", schedule);
  updateProgress();
})();
