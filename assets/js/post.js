// Blog post page: Copy buttons on code blocks, and the contents list marking the section in view.
(function () {
  'use strict';

  function label(button, text) {
    button.textContent = text;
    clearTimeout(button._reset);
    button._reset = setTimeout(function () { button.textContent = 'Copy'; }, 1600);
  }

  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(area);
      ok ? resolve() : reject(new Error('copy failed'));
    });
  }

  function codeButtons() {
    document.querySelectorAll('.post-content pre').forEach(function (pre) {
      var host = pre.parentElement;
      if (!host.classList.contains('highlight')) {
        host = document.createElement('div');
        pre.parentNode.insertBefore(host, pre);
        host.appendChild(pre);
      }
      host.classList.add('code-block');
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-copy';
      button.textContent = 'Copy';
      button.setAttribute('aria-label', 'Copy code to clipboard');
      button.addEventListener('click', function () {
        copy(pre.innerText.replace(/\n$/, '')).then(
          function () { label(button, 'Copied'); },
          function () { label(button, 'Copy failed'); }
        );
      });
      host.appendChild(button);
    });
  }

  function contents() {
    var links = Array.from(document.querySelectorAll('.post-wrap > .hb-toc a[href^="#"]'));
    var entries = links.map(function (link) {
      return { link: link, heading: document.getElementById(decodeURIComponent(link.hash.slice(1))) };
    }).filter(function (entry) { return entry.heading; });
    if (!entries.length) return;
    var frame = 0;
    var current = null;

    function update() {
      frame = 0;
      var offset = Math.min(window.innerHeight * 0.35, 320);
      var active = null;
      entries.forEach(function (entry) {
        if (entry.heading.getBoundingClientRect().top <= offset) active = entry;
      });
      if (active === current) return;
      if (current) current.link.classList.remove('is-active');
      current = active;
      if (current) current.link.classList.add('is-active');
    }

    function schedule() { if (!frame) frame = window.requestAnimationFrame(update); }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
  }

  function init() { codeButtons(); contents(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
