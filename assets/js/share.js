// Share card (layouts/partials/components/page_sharer.html): opened by any [data-share-open] button.
// Touch devices with the Web Share API get the system share sheet instead.
(function () {
  'use strict';
  var card = document.querySelector('[data-share-card]');
  var coarse = window.matchMedia('(pointer: coarse)');
  var url = card ? card.dataset.url : window.location.href;
  var title = card ? card.dataset.title : document.title;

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

  function open() {
    if (coarse.matches && navigator.share) {
      navigator.share({ title: title, url: url }).catch(function () {});
      return;
    }
    if (card && card.showModal) {
      if (!card.open) card.showModal();
      return;
    }
    copy(url);
  }

  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-share-open]')) {
      event.preventDefault();
      open();
    }
  });

  if (!card) return;
  card.addEventListener('click', function (event) {
    // A click on the backdrop lands on the dialog element itself.
    if (event.target === card || event.target.closest('[data-share-close]')) card.close();
  });
  card.querySelectorAll('.share-option').forEach(function (option) {
    option.addEventListener('click', function () { card.close(); });
  });
  var copyButton = card.querySelector('[data-share-copy]');
  if (copyButton) {
    copyButton.addEventListener('click', function () {
      copy(url).then(
        function () { copyButton.textContent = 'Copied'; },
        function () { copyButton.textContent = 'Copy failed'; }
      );
      clearTimeout(copyButton._reset);
      copyButton._reset = setTimeout(function () { copyButton.textContent = 'Copy link'; }, 1800);
    });
  }
})();
