/* Interactive figures for the OSDN blog post.
 * Each <figure class="dp-fig os-fig" data-osdn="..."> is produced by layouts/shortcodes/osdn-figure.html.
 * The frame, controls, legend and tooltip styles are shared with the D-PDLP figures (css/dpdlp-figures.css). */
(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motionQuery.matches;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, reduced() ? 0 : ms));
  const hold = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const afterPaint = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));
  let uid = 0;

  function svg(tag, attrs, parent) {
    const node = document.createElementNS(SVGNS, tag);
    if (attrs) for (const key in attrs) if (attrs[key] != null) node.setAttribute(key, attrs[key]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function el(tag, attrs, parent) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const key in attrs) {
        const value = attrs[key];
        if (value == null) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value;
        else node.setAttribute(key, value);
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function rng(seed) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function whenVisible(node, onEnter, onLeave) {
    if (!('IntersectionObserver' in window)) {
      onEnter();
      return;
    }
    new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) onEnter();
        else if (onLeave) onLeave();
      }
    }, { threshold: 0.35 }).observe(node);
  }

  function choice(parent, label, options, onPick) {
    const group = el('div', { class: 'dp-choice', role: 'group', 'aria-label': label }, parent);
    el('span', { class: 'dp-choice__label', text: label }, group);
    const buttons = options.map(([value, text]) => {
      const button = el('button', { type: 'button', class: 'dp-btn', 'aria-pressed': 'false', text }, group);
      button.addEventListener('click', () => onPick(value));
      return [value, button];
    });
    return (current) => buttons.forEach(([value, button]) => button.setAttribute('aria-pressed', String(value === current)));
  }

  function legend(parent, items) {
    const list = el('ul', { class: 'dp-legend' }, parent);
    for (const [swatch, text] of items) {
      const item = el('li', null, list);
      el('span', { class: `dp-swatch ${swatch}`, 'aria-hidden': 'true' }, item);
      el('span', { text }, item);
    }
    return list;
  }

  function tooltip(figure) {
    const tip = el('div', { class: 'dp-tip', role: 'tooltip' }, figure);
    return {
      show(content, clientX, clientY) {
        tip.innerHTML = content;
        tip.classList.add('is-on');
        const box = figure.getBoundingClientRect();
        const w = tip.offsetWidth;
        const h = tip.offsetHeight;
        let x = clientX - box.left + 14;
        let y = clientY - box.top - h - 12;
        if (x + w > box.width - 8) x = clientX - box.left - w - 14;
        if (y < 8) y = clientY - box.top + 18;
        tip.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`;
      },
      hide() {
        tip.classList.remove('is-on');
      },
    };
  }

  function bindTip(node, tip, content) {
    node.addEventListener('pointermove', (event) => tip.show(content(), event.clientX, event.clientY));
    node.addEventListener('pointerleave', () => tip.hide());
    node.addEventListener('focus', () => {
      const box = node.getBoundingClientRect();
      tip.show(content(), box.left + box.width / 2, box.top);
    });
    node.addEventListener('blur', () => tip.hide());
  }

  // KaTeX is loaded by the theme before this script; fall back to the TeX source without it.
  const rich = (text) => text.replace(/\$([^$]+)\$/g, (_, source) => (window.katex ? window.katex.renderToString(source, { throwOnError: false }) : source));

  // 1.4 × 10⁻³ as HTML.
  function sci(v) {
    if (v >= 0.01) return v.toFixed(v >= 0.1 ? 2 : 3);
    if (v < 1e-12) return '&lt; 10<sup>−12</sup>';
    const e = Math.floor(Math.log10(v));
    const m = v / 10 ** e;
    return `${m.toFixed(1)} × 10<sup>−${-e}</sup>`;
  }

  // An SVG tick label 10^e with a raised exponent.
  function powerLabel(node, e) {
    if (e === 0) {
      node.textContent = '1';
      return;
    }
    node.textContent = '10';
    svg('tspan', { dy: -5, 'font-size': '0.72em' }, node).textContent = `−${-e}`;
  }

  /* ---------------------------------------------------------------------------
   * Figure 1: the best fixed step against the online diagonal step, on the
   * population memory loss f(x) = (x_r² / κ + x_f²) / 2 (Theorem 1, two key directions).
   * ------------------------------------------------------------------------- */
  const STEPS = 12;

  function runSteps(kappa) {
    const lam = [1 / kappa, 1];
    const alpha = 2 / (lam[0] + lam[1]);
    const start = [-2.0, 0.55];
    const loss = (x) => 0.5 * (lam[0] * x[0] * x[0] + lam[1] * x[1] * x[1]);
    const fixed = [start.slice()];
    let x = start.slice();
    for (let k = 0; k < STEPS; k++) {
      x = x.map((v, i) => v - alpha * lam[i] * v);
      fixed.push(x.slice());
    }
    // used[k] is the step that produced iterate k; d starts at the fixed step and follows the hypergradient
    // of h(d) = [f(x - d * g) - f(x)] / |g|² with learning rate 1/L = 1.
    const online = [start.slice()];
    const used = [null];
    let d = [alpha, alpha];
    x = start.slice();
    for (let k = 0; k < STEPS; k++) {
      const g = x.map((v, i) => lam[i] * v);
      const norm = g[0] * g[0] + g[1] * g[1];
      used.push(d.slice());
      if (norm < 1e-300) {
        online.push(x.slice());
        continue;
      }
      const next = x.map((v, i) => v - d[i] * g[i]);
      d = d.map((di, i) => di - (g[i] * g[i] * (lam[i] * di - 1)) / norm);
      x = next;
      online.push(x.slice());
    }
    const f0 = loss(start);
    return { kappa, lam, alpha, loss, fixed, online, used, d, f0, rel: (x) => loss(x) / f0 };
  }

  function stepsFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { kappa: 10, shown: 0, run: 0 };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setKappa = choice(controls, 'Frequent key appears', [[4, '4×'], [10, '10×'], [25, '25×']], (v) => {
      state.kappa = v;
      build();
      play();
    });
    el('span', { class: 'dp-choice__label os-after', text: 'as often as the rare key' }, controls.firstChild);
    const replay = el('button', { type: 'button', class: 'dp-btn', text: 'Replay' }, controls);
    replay.addEventListener('click', () => play());
    legend(body, [['dp-sw-line dp-sw-p3', 'best fixed step'], ['dp-sw-line dp-sw-p1', 'online diagonal step']]);

    const left = el('div', { class: 'os-stack' }, body);
    const right = el('div', { class: 'os-stack' }, body);
    const summary = el('p', { class: 'dp-caption os-caption', 'aria-live': 'polite' }, body);

    let model;
    let reveal = () => {};

    function build() {
      setKappa(state.kappa);
      model = runSteps(state.kappa);
      left.textContent = '';
      right.textContent = '';
      const clip = `os-clip-${++uid}`;

      // Contours, equal scale on both axes, cropped to the outer ellipse.
      const narrow = body.clientWidth < 520;
      const W = narrow ? 420 : 680;
      const outer = model.f0 * 1.12;
      const rx = Math.sqrt((2 * outer) / model.lam[0]);
      const ry = Math.sqrt((2 * outer) / model.lam[1]);
      const s = Math.min((W - 40) / (2 * rx), (narrow ? 200 : 260) / (2 * ry));
      const H = Math.round(2 * ry * s + 44);
      const cx = W / 2;
      const cy = H / 2;
      const P = (p) => [cx + p[0] * s, cy - p[1] * s];
      const root = svg('svg', {
        viewBox: `0 0 ${W} ${H}`,
        class: `dp-svg os-svg-contour${narrow ? ' dp-svg--narrow' : ''}`,
        role: 'img',
        'aria-label': `Contours of the loss, ${state.kappa} times flatter along the rare-key direction, with the paths of the best fixed step and of the online diagonal step.`,
      }, left);
      for (let k = 0; k < 7; k++) {
        const c = outer * 0.4 ** k;
        svg('ellipse', { cx, cy, rx: Math.sqrt((2 * c) / model.lam[0]) * s, ry: Math.sqrt((2 * c) / model.lam[1]) * s, class: 'os-contour', style: `--k:${k}` }, root);
      }
      svg('line', { x1: 6, x2: W - 6, y1: cy, y2: cy, class: 'os-keyaxis' }, root);
      svg('line', { x1: cx, x2: cx, y1: 4, y2: H - 4, class: 'os-keyaxis' }, root);
      svg('text', { x: W - 6, y: cy + 16, 'text-anchor': 'end', class: 'dp-svg-label' }, root).textContent = 'rare-key direction';
      svg('text', { x: cx + 8, y: 15, class: 'dp-svg-label' }, root).textContent = 'frequent-key direction';
      const star = [];
      for (let j = 0; j < 10; j++) {
        const r = j % 2 === 0 ? 7.5 : 3.2;
        const a = Math.PI / 2 + (j * Math.PI) / 5;
        star.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy - r * Math.sin(a)).toFixed(1)}`);
      }
      svg('polygon', { points: star.join(' '), class: 'os-star' }, root);

      const series = [
        { key: 'fixed', name: 'Best fixed step', short: 'fixed', cls: 3, points: model.fixed },
        { key: 'online', name: 'Online diagonal step', short: 'online', cls: 1, points: model.online },
      ];
      for (const sr of series) {
        sr.path = svg('path', { class: `dp-series dp-s${sr.cls}` }, root);
        sr.dots = sr.points.map((p, k) => {
          const [x, y] = P(p);
          const dot = svg('circle', { cx: x, cy: y, r: 4.5, class: `os-dot dp-m${sr.cls}`, tabindex: 0 }, root);
          bindTip(dot, tip, () => {
            const step = k === 0 ? 'Start' : `Step ${k}`;
            let html = `<strong>${sr.name} · ${step}</strong><span class="dp-tip__row">loss / initial loss<b>${sci(model.rel(p))}</b></span>`;
            if (k > 0) {
              const d = sr.key === 'fixed' ? [model.alpha, model.alpha] : model.used[k];
              html += `<span class="dp-tip__row">step used (rare, frequent)<b>${d[0].toFixed(2)}, ${d[1].toFixed(2)}</b></span>`;
            }
            return html;
          });
          return dot;
        });
      }

      // Loss per step, log scale, with the current value at the end of each line.
      const LW = narrow ? 420 : 680;
      const LH = narrow ? 240 : 210;
      const M = { l: 56, r: narrow ? 112 : 132, t: 12, b: 38 };
      const PW = LW - M.l - M.r;
      const PH = LH - M.t - M.b;
      const LO = -8;
      const xs = (k) => M.l + (k / STEPS) * PW;
      const ys = (v) => M.t + (Math.max(LO, Math.log10(Math.max(v, 1e-30))) / LO) * PH;
      const chart = svg('svg', {
        viewBox: `0 0 ${LW} ${LH}`,
        class: `dp-svg os-svg-loss${narrow ? ' dp-svg--narrow' : ''}`,
        role: 'img',
        'aria-label': 'Loss relative to its initial value at each step, on a log scale: a straight line for the fixed step and a curve that bends ever more steeply downward for the online step.',
      }, right);
      const defs = svg('defs', null, chart);
      svg('rect', { x: M.l - 2, y: M.t - 4, width: PW + 6, height: PH + 4 }, svg('clipPath', { id: clip }, defs));
      for (let e = 0; e >= LO; e -= 2) {
        svg('line', { x1: M.l, x2: M.l + PW, y1: ys(10 ** e), y2: ys(10 ** e), class: e === LO ? 'dp-axisline' : 'dp-gridline' }, chart);
        powerLabel(svg('text', { x: M.l - 8, y: ys(10 ** e) + 4, 'text-anchor': 'end', class: 'dp-tick' }, chart), e);
      }
      for (let k = 0; k <= STEPS; k += narrow ? 4 : 2) {
        svg('text', { x: xs(k), y: M.t + PH + 17, 'text-anchor': 'middle', class: 'dp-tick' }, chart).textContent = String(k);
      }
      svg('text', { x: M.l + PW / 2, y: LH - 3, 'text-anchor': 'middle', class: 'dp-tick' }, chart).textContent = 'step';
      svg('text', { x: 14, y: M.t + PH / 2, 'text-anchor': 'middle', transform: `rotate(-90 14 ${M.t + PH / 2})`, class: 'dp-tick' }, chart).textContent = 'loss / initial';
      for (const sr of series) {
        sr.curve = svg('path', { class: `dp-series dp-s${sr.cls}`, 'clip-path': `url(#${clip})` }, chart);
        sr.end = svg('text', { class: 'dp-endlabel' }, chart);
      }
      const rule = svg('line', { y1: M.t, y2: M.t + PH, class: 'dp-rule' }, chart);
      const hit = svg('rect', { x: M.l, y: M.t, width: PW, height: PH, class: 'dp-hit' }, chart);
      hit.addEventListener('pointermove', (event) => {
        const box = chart.getBoundingClientRect();
        const x = ((event.clientX - box.left) / box.width) * LW;
        const k = Math.max(0, Math.min(state.shown, Math.round(((x - M.l) / PW) * STEPS)));
        rule.setAttribute('x1', xs(k));
        rule.setAttribute('x2', xs(k));
        rule.classList.add('is-on');
        tip.show(`<strong>${k === 0 ? 'Start' : `After step ${k}`}</strong>`
          + `<span class="dp-tip__row"><span class="dp-swatch dp-sw-p3"></span>fixed step<b>${sci(model.rel(model.fixed[k]))}</b></span>`
          + `<span class="dp-tip__row"><span class="dp-swatch dp-sw-p1"></span>online step<b>${sci(model.rel(model.online[k]))}</b></span>`, event.clientX, event.clientY);
      });
      hit.addEventListener('pointerleave', () => {
        rule.classList.remove('is-on');
        tip.hide();
      });

      function endLabel(node, name, v) {
        node.textContent = `${name}  `;
        const value = svg('tspan', { class: 'dp-endvalue' }, node);
        if (v >= 0.01) {
          value.textContent = v.toFixed(v >= 0.1 ? 2 : 3);
          return;
        }
        if (v < 1e-8) {
          value.textContent = '< 10';
          svg('tspan', { dy: -5, 'font-size': '0.72em', class: 'dp-endvalue' }, node).textContent = '−8';
          return;
        }
        const e = Math.floor(Math.log10(v));
        value.textContent = `${(v / 10 ** e).toFixed(1)} × 10`;
        svg('tspan', { dy: -5, 'font-size': '0.72em', class: 'dp-endvalue' }, node).textContent = `−${-e}`;
      }

      reveal = (n) => {
        state.shown = n;
        const ends = [];
        for (const sr of series) {
          const upto = sr.points.slice(0, n + 1);
          sr.path.setAttribute('d', `M${upto.map((p) => P(p).map((v) => v.toFixed(1)).join(',')).join(' L')}`);
          sr.curve.setAttribute('d', `M${upto.map((p, k) => `${xs(k).toFixed(1)},${ys(model.rel(p)).toFixed(1)}`).join(' L')}`);
          sr.dots.forEach((dot, k) => {
            // Iterates that have already reached the optimum collapse onto the star.
            const near = k > 0 && Math.hypot(sr.points[k][0] * s, sr.points[k][1] * s) < 2.5;
            dot.classList.toggle('is-hidden', k > n || near);
          });
          const v = model.rel(sr.points[n]);
          endLabel(sr.end, sr.short, v);
          ends.push([sr.end, xs(n) + 8, ys(v) + 4]);
        }
        // Keep the two end labels apart while the lines are close.
        const [a, b] = ends;
        if (Math.abs(a[2] - b[2]) < 15) {
          const mid = (a[2] + b[2]) / 2;
          a[2] = mid - 7.5;
          b[2] = mid + 7.5;
        }
        for (const [node, x, y] of ends) {
          node.setAttribute('x', x);
          node.setAttribute('y', y);
        }
      };

      const kept = ((state.kappa - 1) / (state.kappa + 1)) ** 2;
      summary.innerHTML = rich(`The best fixed step, ${model.alpha.toFixed(2)}, removes the same ${Math.round((1 - kept) * 100)}% of the loss every time. `
        + `The online step learns to take ${model.d[0].toFixed(1)} along the rare direction, where Newton's method would take ${state.kappa}, and gets faster with every step.`);
    }

    async function play() {
      const token = ++state.run;
      if (reduced()) {
        reveal(STEPS);
        return;
      }
      reveal(0);
      await hold(400);
      for (let k = 1; k <= STEPS; k++) {
        if (token !== state.run) return;
        reveal(k);
        await hold(380);
      }
    }

    build();
    reveal(STEPS);
    let seen = false;
    whenVisible(figure, () => {
      if (seen) return;
      seen = true;
      play();
    });
  }

  /* ---------------------------------------------------------------------------
   * Figure 2: the two-phase computation on a toy sequence (L = 8, K = 4, chunks of 4).
   * Phase 1 runs Algorithm 1 of the paper on the keys and gates; phase 2 is DeltaNet's chunkwise pass.
   * ------------------------------------------------------------------------- */
  const FLOW_STEPS = [
    { pill: 'Inputs', text: 'Eight tokens, each with a key $k_t$, a gate $\\beta_t$ and a value $v_t$. OSDN writes the scaled key $\\tilde k_t = d_t \\odot k_t$ into memory instead of $k_t$.' },
    { pill: 'Phase 1', text: 'A vector $d$ goes through the tokens in order. At each token it outputs $\\tilde k_t = d_t \\odot k_t$, then updates itself using only $k_t$ and $\\beta_t$. It never reads the memory.' },
    { pill: 'Write keys ready', text: 'All the write keys are ready before the memory pass starts. This pass costs $O(LK)$.' },
    { pill: 'Chunk 1', text: 'Phase 2 is DeltaNet’s chunkwise kernel, with $\\tilde K$ in the write-side products $BK\\tilde K^\\top$ and $Q\\tilde K^\\top$.' },
    { pill: 'Chunk 2', text: 'Only the boundary state moves between chunks, $S_{[1]} \\to S_{[2]}$, exactly as in DeltaNet.' },
    { pill: 'What changed', text: 'That is the whole change: $K \\to \\tilde K$ in two matrix products, and one extra vector $d$ in the state.' },
  ];
  const FLOW_HOLD = [3800, 1200, 3200, 3600, 3400, 4200];

  function flowToy() {
    const rand = rng(7);
    const L = 8;
    const K = 4;
    const eta = 0.8;
    const tokens = [];
    let d = [1, 1, 1, 1];
    for (let t = 0; t < L; t++) {
      let k = Array.from({ length: K }, () => rand() * 2 - 1);
      k = k.map((v, i) => v * (i === t % K ? 2.2 : 1));
      const n = Math.hypot(...k);
      k = k.map((v) => v / n);
      const beta = 0.4 + 0.5 * rand();
      const v = Array.from({ length: 3 }, () => rand());
      const kt = k.map((ki, i) => d[i] * ki);
      const before = d.slice();
      const sq = k.map((ki) => ki * ki);
      const dot = sq.reduce((acc, s, i) => acc + s * d[i], 0);
      d = d.map((di, i) => Math.min(2, Math.max(0.5, di + eta * beta * (1 - beta * dot) * sq[i])));
      tokens.push({ k, beta, v, kt, before, after: d.slice(), q: (1 - beta * dot) ** 2, qDelta: (1 - beta) ** 2 });
    }
    return { L, K, tokens };
  }

  function flowFigure(figure, body) {
    const tip = tooltip(figure);
    const toy = flowToy();
    const { L, K, tokens } = toy;
    const VW = 640;
    const VH = 384;
    const colX = (t) => 150 + t * 50;
    const CW = 14;
    const CH = 10;
    const GAP = 2;
    const keyY = (i) => 36 + i * (CH + GAP);
    const ktY = (i) => 168 + i * (CH + GAP);
    const maxKt = Math.max(...tokens.flatMap((tk) => tk.kt.map(Math.abs)));

    const stage = el('div', { class: 'dp-stage os-stage-flow' }, body);
    const root = svg('svg', {
      viewBox: `0 0 ${VW} ${VH}`,
      class: 'dp-svg os-svg-flow',
      role: 'img',
      'aria-label': 'Two-phase computation of OSDN: a sweep over keys and gates produces the scaled write keys, then the chunkwise DeltaNet pass uses them in two matrix products while the memory state moves from chunk to chunk.',
    }, stage);

    const math = (x, y, parts, cls = '') => {
      const text = svg('text', { x, y, class: `os-math ${cls}` }, root);
      for (const [str, extra] of parts) {
        const span = svg('tspan', extra && extra.cls ? { class: extra.cls } : null, text);
        if (extra && extra.dy) span.setAttribute('dy', extra.dy);
        if (extra && extra.size) span.setAttribute('font-size', extra.size);
        span.textContent = str;
      }
      return text;
    };
    const label = (x, y, text, cls = '') => {
      const node = svg('text', { x, y, class: `dp-svg-label ${cls}` }, root);
      node.textContent = text;
      return node;
    };

    // Row labels.
    label(16, 56, 'keys');
    math(54, 56, [['k'], ['t', { dy: 3, size: '0.7em' }]]);
    label(16, 97, 'gates');
    math(58, 97, [['β'], ['t', { dy: 3, size: '0.7em' }]]);
    label(16, 126, 'values');
    math(62, 126, [['v'], ['t', { dy: 3, size: '0.7em' }]]);
    label(16, 192, 'write keys');
    math(86, 192, [['k̃', { cls: 'os-green' }], ['t', { dy: 3, size: '0.7em', cls: 'os-green' }]]);
    label(16, 349, 'memory');
    math(70, 349, [['S']]);

    // Phase dividers.
    const divider = (y, tag) => {
      svg('line', { x1: 16, x2: VW - 16, y1: y, y2: y, class: 'os-divider' }, root);
      const t = svg('text', { x: 16, y: y + 15, class: 'os-phase' }, root);
      t.textContent = tag;
      return t;
    };
    const phase1Tag = divider(140, 'PHASE 1 · PRECONDITIONER SWEEP');
    const phase2Tag = divider(222, 'PHASE 2 · CHUNKWISE DELTANET');

    // Inputs per token.
    const inputs = svg('g', null, root);
    const valuesGroup = svg('g', { class: 'os-values' }, root);
    const ktCells = [];
    tokens.forEach((tk, t) => {
      const x = colX(t);
      svg('text', { x: x + CW / 2, y: 26, 'text-anchor': 'middle', class: 'dp-tick os-index' }, inputs).textContent = String(t + 1);
      tk.k.forEach((ki, i) => {
        svg('rect', { x, y: keyY(i), width: CW, height: CH, rx: 2, class: 'os-cell os-cell--key', style: `--a:${(0.12 + 0.8 * Math.abs(ki)).toFixed(2)}` }, inputs);
      });
      svg('rect', { x: x - 6, y: 92, width: 26, height: 5, rx: 2.5, class: 'os-gate-track' }, inputs);
      svg('rect', { x: x - 6, y: 92, width: 26 * tk.beta, height: 5, rx: 2.5, class: 'os-gate' }, inputs);
      tk.v.forEach((vi, i) => {
        svg('rect', { x, y: 108 + i * 8, width: CW, height: 6, rx: 1.5, class: 'os-cell os-cell--value', style: `--a:${(0.2 + 0.6 * vi).toFixed(2)}` }, valuesGroup);
      });
      ktCells.push(tk.kt.map((kti, i) => svg('rect', { x, y: ktY(i), width: CW, height: CH, rx: 2, class: 'os-cell os-cell--kt', style: `--a:${(0.14 + 0.82 * (Math.abs(kti) / maxKt)).toFixed(2)}` }, root)));
      const hit = svg('rect', { x: x - 8, y: 30, width: 30, height: 186, class: 'os-colhit', tabindex: 0 }, root);
      bindTip(hit, tip, () => `<strong>Token ${t + 1}</strong>`
        + `<span class="dp-tip__row">gate β<b>${tk.beta.toFixed(2)}</b></span>`
        + `<span class="dp-tip__row">d before → after<b>${tk.before.map((v) => v.toFixed(2)).join(' ')} → ${tk.after.map((v) => v.toFixed(2)).join(' ')}</b></span>`
        + `<span class="dp-tip__row">residual left, DeltaNet<b>${(tk.qDelta * 100).toFixed(0)}%</b></span>`
        + `<span class="dp-tip__row">residual left, OSDN<b>${(tk.q * 100).toFixed(0)}%</b></span>`
        + '<em class="dp-tip__hint">Residual left: the share of this token’s write error that remains after its own write.</em>');
    });

    // The sweep cursor and the state d.
    const cursor = svg('rect', { x: colX(0) - 7, y: 30, width: CW + 14, height: 186, rx: 7, class: 'os-cursor' }, root);
    const dX = colX(L - 1) + 44;
    const dGroup = svg('g', { class: 'os-dstate' }, root);
    math(dX, 160, [['d', { cls: 'os-green' }]], 'os-dname');
    const dBars = [];
    const dVals = [];
    for (let i = 0; i < K; i++) {
      svg('rect', { x: dX + 14, y: ktY(i), width: 44, height: CH, rx: 2, class: 'os-dtrack' }, dGroup);
      dBars.push(svg('rect', { x: dX + 14, y: ktY(i), width: 0, height: CH, rx: 2, class: 'os-dbar' }, dGroup));
      dVals.push(svg('text', { x: dX + 62, y: ktY(i) + CH - 1, class: 'dp-tick os-dval' }, dGroup));
    }
    const setD = (d) => d.forEach((v, i) => {
      dBars[i].setAttribute('width', (44 * (v - 0.5)) / 1.5 + 2);
      dVals[i].textContent = v.toFixed(2);
    });

    // Phase 2: two chunks of four tokens.
    const chunks = [0, 1].map((c) => {
      const x0 = colX(c * 4) - 10;
      const x1 = colX(c * 4 + 3) + CW + 10;
      const g = svg('g', { class: 'os-chunk' }, root);
      svg('rect', { x: x0, y: 246, width: x1 - x0, height: 74, rx: 9, class: 'os-chunk__box' }, g);
      svg('text', { x: x0 + 8, y: 260, class: 'dp-tick os-chunk__name' }, g).textContent = `chunk ${c + 1}`;
      const mats = [0, 1].map((m) => {
        const mx = (x0 + x1) / 2 + (m === 0 ? -50 : 14);
        const cells = [];
        for (let r = 0; r < 4; r++) {
          for (let q = 0; q < 4; q++) {
            const on = m === 0 ? q < r : q <= r;
            cells.push(svg('rect', { x: mx + q * 9, y: 266 + r * 9, width: 8, height: 8, rx: 1.5, class: `os-mcell${on ? ' is-on' : ''}` }, g));
          }
        }
        const text = svg('text', { x: mx + 17.5, y: 312, 'text-anchor': 'middle', class: 'os-math os-mlabel' }, g);
        const parts = m === 0 ? [['BK'], ['K̃', true], ['ᵀ']] : [['Q'], ['K̃', true], ['ᵀ']];
        for (const [str, green] of parts) svg('tspan', green ? { class: 'os-green os-ktilde' } : null, text).textContent = str;
        return cells;
      });
      return { g, mats };
    });

    // Memory state between chunks.
    const stateX = [colX(0) - 26, colX(4) - 18, colX(7) + CW + 18];
    const states = stateX.map((x, i) => {
      const g = svg('g', { class: `os-state${i === 0 ? ' is-on' : ''}` }, root);
      svg('rect', { x: x - 13, y: 336, width: 26, height: 18, rx: 3, class: 'os-state__box' }, g);
      const text = svg('text', { x, y: 372, 'text-anchor': 'middle', class: 'os-math os-state__name' }, g);
      svg('tspan', null, text).textContent = 'S';
      svg('tspan', { dy: 3, 'font-size': '0.7em' }, text).textContent = `[${i}]`;
      return g;
    });
    const arrows = [0, 1].map((i) => {
      const xA = stateX[i] + 15;
      const xB = stateX[i + 1] - 17;
      const g = svg('g', { class: 'os-arrow' }, root);
      svg('line', { x1: xA, x2: xB, y1: 345, y2: 345 }, g);
      svg('path', { d: `M${xB - 5} 341.5 L${xB + 1} 345 L${xB - 5} 348.5` }, g);
      return g;
    });

    // Controls.
    const pills = el('ol', { class: 'dp-steps' }, body);
    const pillButtons = FLOW_STEPS.map((s, k) => {
      const item = el('li', null, pills);
      const button = el('button', { type: 'button', class: 'dp-step', text: `${k}. ${s.pill}` }, item);
      button.addEventListener('click', () => jump(k));
      return button;
    });
    const caption = el('p', { class: 'dp-caption os-caption', 'aria-live': 'polite' }, body);
    const toolbar = el('div', { class: 'dp-toolbar' }, body);
    const playButton = el('button', { type: 'button', class: 'dp-btn dp-btn--primary', text: 'Play' }, toolbar);
    const nextButton = el('button', { type: 'button', class: 'dp-btn', text: 'Next step' }, toolbar);
    const restartButton = el('button', { type: 'button', class: 'dp-btn', text: 'Restart' }, toolbar);

    function emitted(n) {
      ktCells.forEach((cells, t) => cells.forEach((cell) => cell.classList.toggle('is-on', t < n)));
    }
    function moveCursor(t) {
      cursor.style.transform = `translateX(${colX(t) - colX(0)}px)`;
    }

    // Static picture of step k.
    function settle(k) {
      figure.classList.toggle('os-phase1', k === 1);
      phase1Tag.classList.toggle('is-on', k === 1 || k === 2);
      phase2Tag.classList.toggle('is-on', k >= 3);
      valuesGroup.classList.toggle('is-dim', k === 1 || k === 2);
      cursor.classList.toggle('is-on', k === 1);
      emitted(k >= 2 ? L : k === 1 ? L : 0);
      moveCursor(k === 1 ? L - 1 : 0);
      setD(k >= 1 ? tokens[L - 1].after : tokens[0].before);
      dGroup.classList.toggle('is-hot', k === 2 || k === 5);
      chunks.forEach((c, i) => {
        c.g.classList.toggle('is-active', (k === 3 && i === 0) || (k === 4 && i === 1) || k === 5);
        c.g.classList.toggle('is-done', (k === 4 && i === 0));
      });
      figure.classList.toggle('os-diff', k === 5);
      states.forEach((s, i) => s.classList.toggle('is-on', i === 0 || (i === 1 && k >= 3) || (i === 2 && k >= 4)));
      arrows.forEach((a, i) => a.classList.toggle('is-on', (i === 0 && k === 3) || (i === 1 && k === 4)));
    }

    let step = 0;
    let run = 0;
    let playing = false;
    let autoplay = true;

    function show(k) {
      pillButtons.forEach((button, i) => button.classList.toggle('is-current', i === k));
      caption.innerHTML = rich(FLOW_STEPS[k].text);
    }

    async function animate(k, token) {
      show(k);
      if (k === 1) {
        settle(0);
        figure.classList.add('os-phase1');
        phase1Tag.classList.add('is-on');
        valuesGroup.classList.add('is-dim');
        cursor.classList.add('is-on');
        for (let t = 0; t < L; t++) {
          if (token !== run) return;
          moveCursor(t);
          await sleep(t === 0 ? 350 : 420);
          if (token !== run) return;
          emitted(t + 1);
          setD(tokens[t].after);
          await sleep(320);
        }
        if (token !== run) return;
      }
      settle(k);
    }

    function advance() {
      step = step === FLOW_STEPS.length - 1 ? 0 : step + 1;
      return step;
    }

    async function play() {
      const token = ++run;
      playing = true;
      playButton.textContent = 'Pause';
      while (playing && token === run) {
        await animate(advance(), token);
        if (token !== run) return;
        await hold(FLOW_HOLD[step]);
      }
    }

    function pause(byUser) {
      if (byUser) autoplay = false;
      playing = false;
      run += 1;
      playButton.textContent = 'Play';
      settle(step);
    }

    function jump(k) {
      pause(true);
      step = k;
      settle(k);
      show(k);
    }

    playButton.addEventListener('click', () => (playing ? pause(true) : play()));
    nextButton.addEventListener('click', () => {
      pause(true);
      const token = ++run;
      animate(advance(), token);
    });
    restartButton.addEventListener('click', () => {
      pause(true);
      step = FLOW_STEPS.length - 1;
      play();
    });

    settle(0);
    show(0);
    whenVisible(figure, () => {
      if (autoplay && !playing && !reduced()) {
        step = FLOW_STEPS.length - 1;
        play();
      }
    }, () => {
      if (playing) pause(false);
    });
  }

  /* ---------------------------------------------------------------------------
   * Figures 3 and 4: grouped horizontal bars. Series 0 is the baseline (blue),
   * 1 the online-scaled model (green), 2 the online-scaled model with APF (orange).
   * ------------------------------------------------------------------------- */
  const SERIES_FILL = [3, 1, 2];

  function barScaffold(body, max, ticks) {
    const groups = el('div', { class: 'os-groups' }, body);
    const axis = el('div', { class: 'os-axis', 'aria-hidden': 'true' }, body);
    for (const v of ticks) {
      el('span', { class: 'os-axis__tick', style: `left:${(v / max) * 100}%`, text: v.toFixed(1) }, axis);
    }
    const summary = el('p', { class: 'dp-caption os-caption', 'aria-live': 'polite' }, body);
    return { groups, summary };
  }

  // groups: [{ name, sub, strong, bars: [{ label, series, value }] }]; the first bar of a group is its baseline.
  function renderBars(container, tip, groups, { max, change, tipRows, title }) {
    container.textContent = '';
    for (const g of groups) {
      const group = el('div', { class: `os-group${g.strong ? ' os-group--all' : ''}` }, container);
      const name = el('div', { class: 'os-group__name', text: g.name }, group);
      if (g.sub) el('small', { text: g.sub }, name);
      const bars = el('div', { class: 'os-group__bars' }, group);
      const base = g.bars[0];
      g.bars.forEach((b, m) => {
        const w = (b.value / max) * 100;
        const bar = el('div', { class: 'os-bar', tabindex: 0, style: `--w:${w.toFixed(2)}` }, bars);
        const track = el('div', { class: 'os-bar__track' }, bar);
        const fill = el('div', { class: `os-bar__fill dp-fill-${SERIES_FILL[b.series]}` }, track);
        el('span', { class: 'os-bar__value', html: m === 0 ? b.value.toFixed(3) : `${b.value.toFixed(3)} <small>${change(b.value, base.value)}</small>` }, bar);
        afterPaint(() => { fill.style.width = `${w}%`; });
        bindTip(bar, tip, () => `<strong>${title ? title(g, b) : `${b.label} · ${g.sub}`}</strong>${tipRows(g, b, base, m)}`);
      });
    }
  }

  function numbersTable(body, head, rows) {
    const data = el('details', { class: 'dp-data' }, body);
    el('summary', { text: 'Show the numbers' }, data);
    const table = el('table', null, data);
    const thead = el('thead', null, table);
    const hr = el('tr', null, thead);
    head.forEach((h) => el('th', { text: h }, hr));
    const tbody = el('tbody', null, table);
    for (const [label, ...cells] of rows) {
      const tr = el('tr', null, tbody);
      el('th', { scope: 'row', text: label }, tr);
      cells.forEach((v) => el('td', { text: v.toFixed(3) }, tr));
    }
  }

  /* Figure 3: in-context recall on three delta-rule backbones (paper, main results table). */
  const RECALL_SPLITS = [['all', 'All'], ['single', 'Single pass'], ['repeated', 'Repeated context']];
  const RECALL = [
    { name: 'DeltaNet', sub: '340M', bars: [['DeltaNet', [0.150, 0.155, 0.145]], ['OSDN', [0.198, 0.179, 0.218]], ['OSDN-APF', [0.176, 0.152, 0.199]]] },
    { name: 'Gated DeltaNet', sub: '340M', bars: [['GDN', [0.154, 0.169, 0.139]], ['OSGDN', [0.182, 0.169, 0.195]], ['OSGDN-APF', [0.203, 0.185, 0.221]]] },
    { name: 'KDA', sub: '340M', bars: [['KDA', [0.168, 0.187, 0.150]], ['OSKDA', [0.175, 0.218, 0.133]], ['OSKDA-APF', [0.185, 0.191, 0.179]]] },
    { name: 'DeltaNet', sub: '1.3B', bars: [['DeltaNet', [0.260, 0.293, 0.227]], ['OSDN-APF', [0.266, 0.315, 0.217], 2]] },
  ];
  const RECALL_TEXT = {
    all: 'Online scaling improves recall on all three backbones at 340M. At 1.3B the two models are close.',
    single: 'Each document is read once. On every backbone, the best online-scaled model beats its baseline.',
    repeated: 'The document is read twice, so the keys appear again after the step sizes have adapted. This is where the gains are largest: +50% on DeltaNet and +59% on Gated DeltaNet.',
  };
  const relChange = (v, base) => {
    const p = Math.round((v / base - 1) * 100);
    return p === 0 ? 'same' : `${p > 0 ? '+' : '−'}${Math.abs(p)}%`;
  };

  function recallFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { split: 'all' };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setSplit = choice(controls, 'Recall', RECALL_SPLITS, (v) => {
      state.split = v;
      render();
    });
    legend(body, [['dp-sw-p3', 'baseline'], ['dp-sw-p1', 'online scaled'], ['dp-sw-p2', 'online scaled + APF']]);
    const MAX = 0.35;
    const { groups, summary } = barScaffold(body, MAX, [0, 0.1, 0.2, 0.3]);
    numbersTable(body, ['Model', 'All', 'Single pass', 'Repeated'],
      RECALL.flatMap((g) => g.bars.map(([label, values]) => [`${label} (${g.sub})`, ...values])));

    function render() {
      setSplit(state.split);
      const col = RECALL_SPLITS.findIndex(([key]) => key === state.split);
      const splitName = RECALL_SPLITS[col][1].toLowerCase();
      renderBars(groups, tip, RECALL.map((g) => ({
        name: g.name,
        sub: g.sub,
        bars: g.bars.map(([label, values, series], m) => ({ label, series: series ?? m, value: values[col] })),
      })), {
        max: MAX,
        change: relChange,
        tipRows: (g, b, base, m) => `<span class="dp-tip__row">recall, ${splitName}<b>${b.value.toFixed(3)}</b></span>`
          + (m > 0 ? `<em class="dp-tip__hint">${relChange(b.value, base.value)} against ${base.label}.</em>` : ''),
      });
      summary.textContent = RECALL_TEXT[state.split];
    }

    render();
  }

  /* Figure 4: measured residual ratio q_geo (paper, residual-ratio table). */
  const RESIDUAL = {
    small: {
      models: ['DeltaNet', 'OSDN', 'OSDN-APF'],
      rows: [
        ['All repeated-recall prompts', [0.537, 0.433, 0.425]],
        ['FDA-twice', [0.555, 0.453, 0.452]],
        ['SWDE-twice', [0.490, 0.385, 0.378]],
        ['SQuAD-twice', [0.592, 0.487, 0.459]],
      ],
    },
    large: {
      models: ['DeltaNet', 'OSDN-APF'],
      series: [0, 2],
      rows: [
        ['All repeated-recall prompts', [0.432, 0.265]],
        ['FDA-twice', [0.455, 0.375]],
        ['SWDE-twice', [0.387, 0.309]],
        ['SQuAD-twice', [0.473, 0.102]],
      ],
    },
  };
  const lower = (v, base) => `${Math.round((1 - v / base) * 100)}% lower`;

  function residualFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { scale: 'small' };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setScale = choice(controls, 'Model', [['small', '340M · 10B tokens'], ['large', '1.3B · 100B tokens']], (v) => {
      state.scale = v;
      render();
    });
    const key = legend(body, [['dp-sw-p3', 'DeltaNet'], ['dp-sw-p1', 'OSDN'], ['dp-sw-p2', 'OSDN-APF']]);
    const MAX = 0.6;
    const { groups, summary } = barScaffold(body, MAX, [0, 0.2, 0.4, 0.6]);
    numbersTable(body, ['Model', 'All', 'FDA-tw', 'SWDE-tw', 'SQuAD-tw'],
      ['small', 'large'].flatMap((s) => RESIDUAL[s].models.map((model, m) => [
        `${model} (${s === 'small' ? '340M' : '1.3B'})`, ...RESIDUAL[s].rows.map((row) => row[1][m]),
      ])));

    function render() {
      setScale(state.scale);
      const set = RESIDUAL[state.scale];
      key.children[1].hidden = !set.models.includes('OSDN');
      renderBars(groups, tip, set.rows.map(([name, values], r) => ({
        name,
        strong: r === 0,
        bars: values.map((value, m) => ({ label: set.models[m], series: set.series ? set.series[m] : m, value })),
      })), {
        max: MAX,
        change: lower,
        title: (g, b) => `${b.label} · ${g.name}`,
        tipRows: (g, b, base, m) => `<span class="dp-tip__row">geometric mean of q<sub>t</sub><b>${b.value.toFixed(3)}</b></span>`
          + (m > 0 ? `<em class="dp-tip__hint">${lower(b.value, base.value)} than DeltaNet: each write leaves less of its error behind.</em>` : ''),
      });
      const all = set.rows[0][1];
      summary.textContent = state.scale === 'small'
        ? `At 340M, OSDN lowers the overall residual ratio from ${all[0]} to ${all[1]} and OSDN-APF to ${all[2]}, and both lower it on every task.`
        : `At 1.3B, OSDN-APF lowers the overall residual ratio from ${all[0]} to ${all[1]}, a ${Math.round((1 - all[1] / all[0]) * 100)}% drop, and lowers it on every task.`;
    }

    render();
  }

  const FIGURES = {
    steps: stepsFigure,
    flow: flowFigure,
    recall: recallFigure,
    residual: residualFigure,
  };

  function init() {
    document.querySelectorAll('.os-fig[data-osdn]').forEach((figure) => {
      const build = FIGURES[figure.dataset.osdn];
      const body = figure.querySelector('.dp-fig__body');
      if (!build || !body || figure.dataset.ready) return;
      figure.dataset.ready = 'true';
      figure.classList.add('dp-instant');
      build(figure, body);
      afterPaint(() => figure.classList.remove('dp-instant'));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
