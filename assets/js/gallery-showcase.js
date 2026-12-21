(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;

  /* Opening carousel: cross-fades album covers, preloading one slide ahead. */
  var hero = document.querySelector('[data-gx-hero]');
  if (hero) {
    var slides = Array.from(hero.querySelectorAll('.gx-slide'));
    var captions = Array.from(hero.querySelectorAll('.gx-hero-caption'));
    var steps = Array.from(hero.querySelectorAll('.gx-step'));
    var DURATION = 6500;
    var current = 0;
    var timer = 0;
    var visible = true;
    var request = 0;

    var load = function (slide) {
      var img = slide.querySelector('img');
      if (img.dataset.srcset) { img.srcset = img.dataset.srcset; img.removeAttribute('data-srcset'); }
      if (img.dataset.src) { img.src = img.dataset.src; img.removeAttribute('data-src'); }
      return img;
    };
    var restart = function (el) {
      el.classList.remove('is-active');
      void el.offsetWidth; // restart the CSS animation
      el.classList.add('is-active');
    };
    var schedule = function () {
      clearTimeout(timer);
      var playing = !reduced && visible && !document.hidden && slides.length > 1;
      hero.classList.toggle('is-playing', playing);
      if (playing) timer = setTimeout(function () { show(current + 1); }, DURATION);
    };
    var show = function (next) {
      var target = (next + slides.length) % slides.length;
      var token = ++request;
      var img = load(slides[target]);
      var apply = function () {
        if (token !== request) return;
        var previous = slides[current];
        if (previous !== slides[target]) {
          // The outgoing slide keeps its push-in running underneath while the new one fades in.
          slides.forEach(function (slide) { slide.classList.remove('is-leaving'); });
          previous.classList.add('is-leaving');
          previous.classList.remove('is-active');
          clearTimeout(previous.leaveTimer);
          previous.leaveTimer = setTimeout(function () { previous.classList.remove('is-leaving'); }, 1600);
          restart(slides[target]);
        }
        current = target;
        steps.forEach(function (step, i) {
          if (i === target) { restart(step); step.setAttribute('aria-current', 'true'); }
          else { step.classList.remove('is-active'); step.removeAttribute('aria-current'); }
        });
        captions.forEach(function (caption, i) {
          var on = i === target;
          caption.classList.toggle('is-active', on);
          caption.tabIndex = on ? 0 : -1;
          if (on) caption.removeAttribute('aria-hidden'); else caption.setAttribute('aria-hidden', 'true');
        });
        if (slides.length > 1) load(slides[(target + 1) % slides.length]);
        schedule();
      };
      if (img.complete && img.naturalWidth) apply();
      else { img.addEventListener('load', apply, {once: true}); img.addEventListener('error', apply, {once: true}); }
    };

    steps.forEach(function (step, i) { step.addEventListener('click', function () { show(i); }); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        var was = visible;
        visible = entries[0].isIntersecting;
        if (visible && !was) show(current); else if (!visible) schedule();
      }, {threshold: .15}).observe(hero);
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) schedule(); else show(current); });
    if (slides.length > 1) load(slides[1]);
    schedule();
  }

  /* Hover previews: while the pointer rests on a card, it plays the album's other frames in a random order. The
     order is a shuffled deck: every frame comes up once before any repeats, and the deck carries over between
     hovers, so a few short hovers show the whole album. Only the next frame is fetched ahead. */
  if (!reduced) {
    document.querySelectorAll('[data-gx-previews]').forEach(function (card) {
      var media = card.querySelector('.gx-card-media');
      var urls;
      try { urls = JSON.parse(card.dataset.gxPreviews); } catch (e) { return; }
      if (!media || !urls || !urls.length) return;
      var layers = {};
      var deck = [];
      var shown = null;
      var next = null;
      var timer = 0;
      var active = false;

      var layer = function (url) {
        if (!layers[url]) {
          var img = new Image();
          img.className = 'gx-preview';
          img.alt = '';
          img.decoding = 'async';
          img.src = url;
          media.appendChild(img);
          layers[url] = img;
        }
        return layers[url];
      };
      var draw = function () {
        if (!deck.length) {
          deck = urls.slice();
          for (var i = deck.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var swap = deck[i]; deck[i] = deck[j]; deck[j] = swap;
          }
          /* A new deck never opens with the frame already on screen. */
          if (deck.length > 1 && deck[deck.length - 1] === shown) {
            deck[deck.length - 1] = deck[0]; deck[0] = shown;
          }
        }
        var url = deck.pop();
        layer(url);
        return url;
      };
      var advance = function () {
        if (!active) return;
        var img = layers[next];
        if (!img.complete) { timer = setTimeout(advance, 150); return; }
        if (!img.naturalWidth) { next = draw(); timer = setTimeout(advance, 150); return; }
        if (shown) layers[shown].classList.remove('is-on');
        img.classList.add('is-on');
        shown = next;
        next = draw();
        timer = setTimeout(advance, 1150);
      };
      var start = function () {
        if (active) return;
        active = true;
        card.classList.add('is-previewing');
        if (!next) next = draw();
        timer = setTimeout(advance, 1150);
      };
      var stop = function () {
        active = false;
        clearTimeout(timer);
        card.classList.remove('is-previewing');
        if (shown) layers[shown].classList.remove('is-on');
        shown = null;
      };
      card.addEventListener('pointerenter', function (event) { if (event.pointerType !== 'touch') start(); });
      card.addEventListener('pointerleave', stop);
      card.addEventListener('focus', start);
      card.addEventListener('blur', stop);
    });
  }

  /* Scroll reveal for section headings and cards. */
  var reveals = document.querySelectorAll('[data-gx-reveal]');
  if (!reduced && reveals.length && 'IntersectionObserver' in window) {
    root.classList.add('gx-motion');
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      });
    }, {rootMargin: '0px 0px -8% 0px', threshold: .08});
    reveals.forEach(function (el) { observer.observe(el); });
  }
})();
