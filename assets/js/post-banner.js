// Fades and drifts the full-width drawing at the top of a blog post as the page scrolls.
(function () {
  'use strict';
  var banner = document.querySelector('[data-post-banner]');
  if (!banner) return;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var frame = 0;
  var height = 1;

  function measure() { height = Math.max(1, banner.offsetHeight); }

  function render() {
    frame = 0;
    if (reduced.matches) {
      ['--banner-fade', '--banner-shift', '--banner-scale'].forEach(function (name) { banner.style.removeProperty(name); });
      return;
    }
    var progress = Math.max(0, Math.min(1, window.scrollY / (height * 0.85)));
    var eased = progress * progress * (3 - 2 * progress);
    banner.style.setProperty('--banner-fade', (1 - eased).toFixed(3));
    banner.style.setProperty('--banner-shift', (progress * height * 0.28).toFixed(1) + 'px');
    banner.style.setProperty('--banner-scale', (1 - progress * 0.06).toFixed(4));
  }

  function schedule() { if (!frame) frame = window.requestAnimationFrame(render); }

  measure();
  render();
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', function () { measure(); schedule(); });
  if (reduced.addEventListener) reduced.addEventListener('change', schedule);
})();
