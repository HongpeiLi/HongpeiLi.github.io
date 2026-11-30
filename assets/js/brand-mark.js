(function () {
  'use strict';

  // Draw the one-line rose mark: the navbar copy once per session, footer copies when they scroll into view.
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || !('IntersectionObserver' in window)) return;

  var root = document.documentElement;
  var header = document.querySelector('#site-header .brand-mark');
  var seen = false;
  try { seen = sessionStorage.getItem('brand-mark-drawn') === '1'; } catch (e) {}

  function draw(mark) {
    mark.classList.add('is-pending');
    // Two frames so the hidden state paints before the transition starts.
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { mark.classList.add('is-drawn'); });
    });
  }

  root.classList.add('brand-motion');
  if (header && !seen) {
    draw(header);
    try { sessionStorage.setItem('brand-mark-drawn', '1'); } catch (e) {}
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      draw(entry.target);
    });
  }, {threshold: .6});
  document.querySelectorAll('.site-colophon .brand-mark').forEach(function (mark) {
    mark.classList.add('is-pending');
    observer.observe(mark);
  });
})();
