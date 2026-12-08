/* Native details also work without JavaScript; enhance hover and dismissal. */
(() => {
  const chart = document.querySelector('.identity-diffraction');
  if (!chart) return;
  const peaks = [...chart.querySelectorAll('.xrd-peak')];
  let closeTimer;
  let hoverOpened = null;
  function closeOthers(current) {
    peaks.forEach(peak => { if (peak !== current) peak.open = false; });
  }
  peaks.forEach(peak => {
    const summary = peak.querySelector('summary');
    const detail = peak.querySelector('.xrd-detail');
    peak.addEventListener('toggle', () => { if (peak.open) closeOthers(peak); });
    summary.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(closeTimer); closeOthers(peak);
      hoverOpened = peak.open ? null : peak;
      peak.open = true;
    });
    summary.addEventListener('click', event => {
      // A mouse click after hover keeps its newly revealed detail available.
      if (hoverOpened === peak) { event.preventDefault(); hoverOpened = null; }
    });
    function scheduleClose(event) {
      if (event.pointerType === 'mouse') closeTimer = setTimeout(() => { peak.open = false; }, 220);
    }
    summary.addEventListener('pointerleave', scheduleClose);
    detail.addEventListener('pointerenter', () => clearTimeout(closeTimer));
    detail.addEventListener('pointerleave', scheduleClose);
    peak.addEventListener('focusin', () => clearTimeout(closeTimer));
    peak.addEventListener('focusout', () => setTimeout(() => {
      if (!peak.contains(document.activeElement)) peak.open = false;
    }, 0));
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.xrd-peak')) closeOthers(null);
  });
  chart.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const open = peaks.find(peak => peak.open);
    if (open) { open.open = false; open.querySelector('summary').focus(); event.preventDefault(); }
  });
})();
