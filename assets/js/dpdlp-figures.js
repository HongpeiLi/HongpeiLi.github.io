/* Interactive figures for the D-PDLP blog post.
 * Each <figure class="dp-fig" data-dpdlp="..."> is produced by layouts/shortcodes/dpdlp-figure.html. */
(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motionQuery.matches;
  // Animation delays collapse under reduced motion; reading pauses do not.
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, reduced() ? 0 : ms));
  const hold = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const afterPaint = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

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

  function shuffle(items, rand) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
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

  // KaTeX is loaded by the theme before this script; fall back to plain text without it.
  function tex(node, source) {
    if (window.katex) {
      try {
        window.katex.render(source, node, { throwOnError: false });
        return node;
      } catch (error) {
        // fall through to plain text
      }
    }
    node.textContent = source;
    return node;
  }

  const rich = (text) => text.replace(/\$([^$]+)\$/g, (_, source) => (window.katex ? window.katex.renderToString(source, { throwOnError: false }) : source));

  function bindTip(node, tip, content) {
    node.addEventListener('pointermove', (event) => tip.show(content(), event.clientX, event.clientY));
    node.addEventListener('pointerleave', () => tip.hide());
    node.addEventListener('focus', () => {
      const box = node.getBoundingClientRect();
      tip.show(content(), box.left + box.width / 2, box.top);
    });
    node.addEventListener('blur', () => tip.hide());
  }

  function gridIcon(parent, rows, cols) {
    const icon = svg('svg', { viewBox: '0 0 44 28', 'aria-hidden': 'true' }, parent);
    const gap = 1.5;
    const cell = Math.min((40 - gap * (cols - 1)) / cols, (24 - gap * (rows - 1)) / rows);
    const w = cols * cell + (cols - 1) * gap;
    const h = rows * cell + (rows - 1) * gap;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        svg('rect', {
          x: ((44 - w) / 2 + j * (cell + gap)).toFixed(2),
          y: ((28 - h) / 2 + i * (cell + gap)).toFixed(2),
          width: cell.toFixed(2),
          height: cell.toFixed(2),
          rx: 1,
        }, icon);
      }
    }
    return icon;
  }

  /* Horizontal stacked bar shared by Figures 3 and 5. */
  function stackRow(parent, tip, rowsShape, name, sub, onFocus) {
    const row = el('div', { class: 'dp-srow', role: 'group' }, parent);
    const icon = el('span', { class: 'dp-srow__icon', 'aria-hidden': 'true' }, row);
    gridIcon(icon, rowsShape[0], rowsShape[1]);
    const nameBox = el('span', { class: 'dp-srow__name' }, row);
    el('span', { text: name }, nameBox);
    const subBox = el('small', { text: sub || '' }, nameBox);
    const track = el('span', { class: 'dp-srow__track' }, row);
    const pieces = [1, 2, 3, 4].map((k) => {
      const piece = el('span', { class: `dp-piece dp-p${k}` }, track);
      piece.addEventListener('pointermove', (event) => tip.show(piece.dataset.tip || '', event.clientX, event.clientY));
      piece.addEventListener('pointerenter', () => onFocus && onFocus(k));
      piece.addEventListener('pointerleave', () => {
        tip.hide();
        if (onFocus) onFocus(0);
      });
      return piece;
    });
    const ref = el('span', { class: 'dp-srow__ref', 'aria-hidden': 'true' }, track);
    const total = el('span', { class: 'dp-srow__total' }, row);
    const note = el('span', { class: 'dp-srow__note' }, row);
    return { row, pieces, ref, total, note, subBox };
  }

  function fillRow(r, values, scale, labels, unit = 'ms') {
    const sum = values.reduce((a, b) => a + b, 0);
    let last = -1;
    values.forEach((v, k) => {
      if (v > 0) last = k;
    });
    r.pieces.forEach((piece, k) => {
      const share = sum > 0 ? Math.round((100 * values[k]) / sum) : 0;
      piece.style.width = `${(values[k] / scale) * 100}%`;
      piece.classList.toggle('is-zero', values[k] <= 0);
      piece.classList.toggle('is-end', k === last);
      piece.dataset.tip = `<strong>${labels[k]}</strong><br>${values[k].toFixed(3)} ${unit} · ${share}%`;
    });
    r.row.setAttribute('aria-label', labels.map((label, k) => `${label} ${values[k].toFixed(3)} ${unit}`).join(', '));
  }

  /* ---------------------------------------------------------------------------
   * Figure 1: the same solve on 1, 4, and 8 GPUs, as a race
   * ------------------------------------------------------------------------- */
  const RACE = {
    mcf5k: { label: 'mcf_5000_100_250', times: [9173, 3159, 1732] },
    mcf: { label: 'mcf_2500_100_500', times: [2943, 935, 504] },
    zib03: { label: 'zib03', times: [812, 336, 245] },
    sdm: { label: 'sdm_50k_500k_15_10', times: [377, 92, 61] },
  };
  const RACE_GPUS = [1, 4, 8];
  const RACE_MS = 6500;

  function duration(seconds) {
    const s = Math.round(seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
    if (m) return `${m} min ${String(sec).padStart(2, '0')} s`;
    return `${sec} s`;
  }

  function raceFigure(figure, body) {
    const state = { inst: 'mcf5k' };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setInst = choice(controls, 'Instance', Object.entries(RACE).map(([key, r]) => [key, r.label]), (v) => {
      state.inst = v;
      start();
    });
    const replay = el('button', { type: 'button', class: 'dp-btn', text: 'Replay' }, controls);
    replay.addEventListener('click', () => start());

    const clockBox = el('div', { class: 'dp-race__clock' }, body);
    el('span', { class: 'dp-race__clock-label', text: 'Solve time so far' }, clockBox);
    const clock = el('b', { class: 'dp-race__clock-value', text: '0 s' }, clockBox);

    const lanes = RACE_GPUS.map((g, k) => {
      const row = el('div', { class: 'dp-race__lane' }, body);
      el('span', { class: 'dp-race__name', text: g === 1 ? '1 H100' : `${g} H100s` }, row);
      const track = el('span', { class: 'dp-race__track' }, row);
      const fill = el('span', { class: `dp-race__fill dp-race__fill--${k + 1}` }, track);
      el('span', { class: 'dp-race__flag', 'aria-hidden': 'true' }, track);
      const status = el('span', { class: 'dp-race__status' }, row);
      return { row, fill, status };
    });
    const summary = el('p', { class: 'dp-caption', 'aria-live': 'polite' }, body);

    let frame = 0;
    let begun = 0;

    function draw(elapsed) {
      const r = RACE[state.inst];
      clock.textContent = duration(Math.min(elapsed, r.times[0]));
      lanes.forEach((lane, k) => {
        const t = r.times[k];
        const progress = Math.min(elapsed / t, 1);
        lane.fill.style.width = `${progress * 100}%`;
        const done = progress >= 1;
        lane.row.classList.toggle('is-done', done);
        if (done) {
          lane.status.textContent = k === 0 ? duration(t) : `${duration(t)} · ${(r.times[0] / t).toFixed(1)}× faster`;
        } else {
          lane.status.textContent = `${Math.floor(progress * 100)}%`;
        }
      });
      const r8 = r.times[2];
      summary.textContent = elapsed >= r.times[0]
        ? `On eight H100s, ${r.label} solves in ${duration(r8)} instead of ${duration(r.times[0])}.`
        : elapsed >= r8
          ? `Eight GPUs are done. One GPU is ${Math.floor((100 * r8) / r.times[0])}% of the way there.`
          : '';
    }

    function tick(now) {
      const r = RACE[state.inst];
      const elapsed = ((now - begun) / RACE_MS) * r.times[0];
      draw(elapsed);
      if (elapsed < r.times[0]) frame = requestAnimationFrame(tick);
    }

    function start() {
      setInst(state.inst);
      cancelAnimationFrame(frame);
      if (reduced()) {
        draw(Infinity);
        return;
      }
      begun = performance.now();
      frame = requestAnimationFrame(tick);
    }

    setInst(state.inst);
    draw(0);
    let seen = false;
    whenVisible(figure, () => {
      if (seen) return;
      seen = true;
      start();
    });
  }

  /* ---------------------------------------------------------------------------
   * Figure 1: one PDLP iteration on a 2 × 4 grid of GPUs
   * ------------------------------------------------------------------------- */
  const ITER_STEPS = [
    { pill: 'Layout', text: 'Each GPU owns one tile of A, plus the piece of x above its tile and the piece of y beside it. Hover over a tile to see what that GPU stores.' },
    { pill: 'Local Aᵀy', text: 'Every GPU multiplies its tile by its piece of y. The results land under the columns, but each one is only part of Aᵀy.' },
    { pill: 'AllReduce_R', text: 'AllReduce_R adds the parts down each column: the two GPUs in a column exchange and sum their results. First communication step.' },
    { pill: 'Update x', text: 'Each column’s sum updates its piece of x, entry by entry, with no communication.' },
    { pill: 'Local Ax̄', text: 'Every GPU multiplies its tile by its piece of x. The results land beside the rows, again as parts of Ax̄.' },
    { pill: 'AllReduce_C', text: 'AllReduce_C adds the parts across each row: the four GPUs in a row sum their results. Second and last communication step.' },
    { pill: 'Update y', text: 'Each row’s sum updates its piece of y. Then the next iteration starts.' },
  ];
  const ITER_HOLD = [3400, 2400, 2200, 2000, 2400, 2200, 2400];

  function iterationFigure(figure, body) {
    figure.classList.add('dp-iter');
    const R = 2;
    const C = 4;
    const TW = 90;
    const TH = 80;
    const MX = 170;
    const MY = 64;
    const BAR = 9;
    const STEP = 13;
    const BELOW = MY + R * TH + 16;
    const RIGHT = MX + C * TW + 16;
    const XROW = MY - 26;
    const YCOL = MX - 26;
    const gpu = (i, j) => i * C + j + 1;

    const stage = el('div', { class: 'dp-stage dp-stage--iter' }, body);
    const root = svg('svg', {
      viewBox: `118 14 ${RIGHT + 3 * STEP + BAR + 18 - 118} ${BELOW + STEP + BAR + 18 - 14}`,
      class: 'dp-svg dp-svg--iter',
      role: 'img',
      'aria-label': 'Animation of one distributed PDHG iteration: a matrix split into a 2 by 4 grid of tiles, one per GPU.',
    }, stage);
    const layer = () => svg('g', null, root);
    const tileLayer = layer();
    const groupLayer = layer();
    const scanLayer = layer();
    const vecLayer = layer();
    const partLayer = layer();
    const labelLayer = layer();
    const hitLayer = layer();

    // Communicator groups: a grid column with its partial results below, a grid row with its results to the right.
    const colGroups = [];
    const rowGroups = [];
    for (let j = 0; j < C; j++) {
      colGroups.push(svg('rect', { x: MX + j * TW + 2, y: MY + 2, width: TW - 4, height: BELOW + STEP + BAR + 4 - (MY + 2), rx: 8, class: 'dp-group' }, groupLayer));
    }
    for (let i = 0; i < R; i++) {
      rowGroups.push(svg('rect', { x: MX + 2, y: MY + i * TH + 2, width: RIGHT + 3 * STEP + BAR + 4 - (MX + 2), height: TH - 4, rx: 8, class: 'dp-group' }, groupLayer));
    }

    const rand = rng(5);
    const tiles = [];
    for (let i = 0; i < R; i++) {
      for (let j = 0; j < C; j++) {
        const x = MX + j * TW;
        const y = MY + i * TH;
        const rect = svg('rect', { x, y, width: TW, height: TH, class: 'dp-tile' }, tileLayer);
        const count = 7 + Math.floor(rand() * 10);
        for (let k = 0; k < count; k++) {
          svg('circle', { cx: (x + 10 + rand() * (TW - 20)).toFixed(1), cy: (y + 26 + rand() * (TH - 34)).toFixed(1), r: 2, class: 'dp-nz' }, tileLayer);
        }
        svg('text', { x: x + 8, y: y + 17, class: 'dp-svg-label dp-tile-label' }, labelLayer).textContent = `GPU ${gpu(i, j)}`;
        const hit = svg('rect', { x, y, width: TW, height: TH, class: 'dp-tilehit', tabindex: 0, role: 'button', 'aria-label': `GPU ${gpu(i, j)}` }, hitLayer);
        tiles.push({ i, j, rect, hit });
      }
    }

    const xs = [];
    for (let j = 0; j < C; j++) xs.push(svg('rect', { x: MX + j * TW + 5, y: XROW, width: TW - 10, height: 14, rx: 2, class: 'dp-xseg' }, vecLayer));
    const ys = [];
    for (let i = 0; i < R; i++) ys.push(svg('rect', { x: YCOL, y: MY + i * TH + 5, width: 14, height: TH - 10, rx: 2, class: 'dp-yseg' }, vecLayer));

    const rowScans = [];
    for (let i = 0; i < R; i++) rowScans.push(svg('line', { x1: MX, x2: MX, y1: MY + i * TH + 4, y2: MY + (i + 1) * TH - 4, class: 'dp-scan dp-scan--y' }, scanLayer));
    const colScans = [];
    for (let j = 0; j < C; j++) colScans.push(svg('line', { x1: MX + j * TW + 4, x2: MX + (j + 1) * TW - 4, y1: MY, y2: MY, class: 'dp-scan dp-scan--x' }, scanLayer));

    // Partial results of A^T y (below the columns) and of A x-bar (beside the rows).
    const gParts = [];
    const vParts = [];
    for (let i = 0; i < R; i++) {
      for (let j = 0; j < C; j++) {
        const gy = BELOW + i * STEP;
        gParts.push({
          node: svg('rect', { x: MX + j * TW + 5, y: gy, width: TW - 10, height: BAR, rx: 2, class: 'dp-p' }, partLayer),
          start: [0, MY + (i + 1) * TH - BAR - 6 - gy],
          meet: [0, BELOW + STEP / 2 - gy],
          fly: [0, XROW + 2 - gy],
        });
        const vx = RIGHT + j * STEP;
        vParts.push({
          node: svg('rect', { x: vx, y: MY + i * TH + 5, width: BAR, height: TH - 10, rx: 2, class: 'dp-p' }, partLayer),
          start: [MX + (j + 1) * TW - BAR - 6 - vx, 0],
          meet: [RIGHT + 1.5 * STEP - vx, 0],
          fly: [YCOL + 2 - vx, 0],
        });
      }
    }

    const text = (x, y, content, cls, anchor = 'middle') => {
      const node = svg('text', { x, y, 'text-anchor': anchor, class: cls }, labelLayer);
      node.textContent = content;
      return node;
    };
    text(MX - 12, XROW + 12, 'x', 'dp-vec-label', 'end');
    text(YCOL - 8, MY + TH + 5, 'y', 'dp-vec-label', 'end');
    const gLabel = text(MX - 12, BELOW + STEP + 4, 'Aᵀy', 'dp-area-label', 'end');
    const vLabel = text(RIGHT + 1.5 * STEP + BAR / 2, MY - 10, 'Ax̄', 'dp-area-label');

    const toolbar = el('div', { class: 'dp-toolbar' }, body);
    const playButton = el('button', { type: 'button', class: 'dp-btn dp-btn--primary', text: 'Play' }, toolbar);
    const nextButton = el('button', { type: 'button', class: 'dp-btn', text: 'Next step' }, toolbar);
    const restartButton = el('button', { type: 'button', class: 'dp-btn', text: 'Restart' }, toolbar);
    const counter = el('span', { class: 'dp-counter' }, toolbar);
    const pills = el('ol', { class: 'dp-steps' }, body);
    const pillButtons = ITER_STEPS.map((s, k) => {
      const item = el('li', null, pills);
      const button = el('button', { type: 'button', class: 'dp-step', text: `${k}. ${s.pill}` }, item);
      button.addEventListener('click', () => jump(k));
      return button;
    });
    const caption = el('p', { class: 'dp-caption', 'aria-live': 'polite' }, body);
    const inspectLine = el('p', { class: 'dp-inspect', 'aria-live': 'polite' }, body);
    legend(body, [
      ['dp-sw-x', 'x, primal'],
      ['dp-sw-y', 'y, dual'],
      ['dp-sw-part', 'partial result'],
      ['dp-sw-sum', 'summed result'],
      ['dp-sw-group', 'GPUs in one AllReduce'],
    ]);

    // Which GPU's storage is highlighted.
    function inspect(target) {
      tiles.forEach((t) => {
        const on = target && t.i === target.i && t.j === target.j;
        t.rect.classList.toggle('is-inspect', Boolean(on));
        t.rect.classList.toggle('is-dim', Boolean(target) && !on);
      });
      xs.forEach((node, j) => node.classList.toggle('is-inspect', Boolean(target) && j === target.j));
      ys.forEach((node, i) => node.classList.toggle('is-inspect', Boolean(target) && i === target.i));
      if (!target) {
        inspectLine.textContent = 'Hover over a tile to see what that GPU stores.';
        return;
      }
      const k = gpu(target.i, target.j);
      const sameCol = [];
      const sameRow = [];
      for (let i = 0; i < R; i++) if (i !== target.i) sameCol.push(gpu(i, target.j));
      for (let j = 0; j < C; j++) if (j !== target.j) sameRow.push(gpu(target.i, j));
      inspectLine.textContent = `GPU ${k} stores tile A[${target.i + 1},${target.j + 1}], x[${target.j + 1}], and y[${target.i + 1}]. The same x[${target.j + 1}] is also on GPU ${sameCol.join(', ')}; the same y[${target.i + 1}] is on GPUs ${sameRow.join(', ')}.`;
    }
    const defaultInspect = () => inspect(step === 0 ? { i: 1, j: 1 } : null);
    tiles.forEach((t) => {
      t.hit.addEventListener('pointerenter', () => inspect(t));
      t.hit.addEventListener('pointerleave', defaultInspect);
      t.hit.addEventListener('focus', () => inspect(t));
      t.hit.addEventListener('blur', defaultInspect);
    });

    const move = (part, offset) => {
      part.node.style.transform = `translate(${offset[0]}px, ${offset[1]}px)`;
    };
    function setParts(parts, mode) {
      for (const part of parts) {
        if (mode === 'hidden') {
          part.node.classList.add('dp-noanim');
          move(part, part.start);
          part.node.style.opacity = '0';
          part.node.classList.remove('is-sum');
          part.node.getBoundingClientRect();
          part.node.classList.remove('dp-noanim');
        } else if (mode === 'slot') {
          move(part, [0, 0]);
          part.node.style.opacity = '1';
          part.node.classList.remove('is-sum');
        } else if (mode === 'meet' || mode === 'sum') {
          move(part, part.meet);
          part.node.style.opacity = '1';
          part.node.classList.toggle('is-sum', mode === 'sum');
        } else if (mode === 'fly') {
          move(part, part.fly);
          part.node.style.opacity = '0';
        }
      }
    }
    const groups = (which) => {
      colGroups.forEach((g) => g.classList.toggle('is-on', which === 'col'));
      rowGroups.forEach((g) => g.classList.toggle('is-on', which === 'row'));
    };
    const busy = (on) => tiles.forEach((t) => t.rect.classList.toggle('is-busy', on));
    const flash = (nodes) => nodes.forEach((node) => {
      node.classList.remove('dp-flash');
      node.getBoundingClientRect();
      node.classList.add('dp-flash');
    });
    function scan(lines, axis, distance) {
      lines.forEach((line) => {
        line.classList.remove('is-run');
        line.style.transform = 'translate(0px, 0px)';
        line.getBoundingClientRect();
        line.classList.add('is-run');
        line.style.transform = axis === 'x' ? `translate(${distance}px, 0px)` : `translate(0px, ${distance}px)`;
      });
    }
    const unscan = () => [...rowScans, ...colScans].forEach((line) => {
      line.classList.remove('is-run');
      line.style.transform = 'translate(0px, 0px)';
    });

    // Resting state at the end of step k; jumping to a step uses only this.
    function settle(k) {
      unscan();
      busy(false);
      groups(k === 2 ? 'col' : k === 5 ? 'row' : null);
      setParts(gParts, k === 1 ? 'slot' : k === 2 ? 'sum' : 'hidden');
      setParts(vParts, k === 4 ? 'slot' : k === 5 ? 'sum' : 'hidden');
      gLabel.classList.toggle('is-on', k === 1 || k === 2);
      vLabel.classList.toggle('is-on', k === 4 || k === 5);
      defaultInspect();
    }

    let step = 0;
    let iteration = 1;
    let run = 0;
    let playing = false;
    let autoplay = true;

    function show(k) {
      pillButtons.forEach((button, i) => button.classList.toggle('is-current', i === k));
      caption.textContent = ITER_STEPS[k].text;
      counter.textContent = k >= 1 ? `Iteration ${iteration}` : '';
    }

    async function animate(k, token) {
      show(k);
      const live = () => token === run;
      if (k === 1 || k === 4) {
        const rows = k === 1;
        setParts(rows ? gParts : vParts, 'hidden');
        groups(null);
        busy(true);
        scan(rows ? rowScans : colScans, rows ? 'x' : 'y', rows ? C * TW : R * TH);
        await sleep(950);
        if (!live()) return;
        unscan();
        (rows ? gLabel : vLabel).classList.add('is-on');
        setParts(rows ? gParts : vParts, 'slot');
        await sleep(650);
        if (!live()) return;
      } else if (k === 2 || k === 5) {
        const parts = k === 2 ? gParts : vParts;
        groups(k === 2 ? 'col' : 'row');
        await sleep(450);
        if (!live()) return;
        setParts(parts, 'meet');
        await sleep(650);
        if (!live()) return;
      } else if (k === 3 || k === 6) {
        const parts = k === 3 ? gParts : vParts;
        groups(null);
        (k === 3 ? gLabel : vLabel).classList.remove('is-on');
        setParts(parts, 'fly');
        await sleep(600);
        if (!live()) return;
        flash(k === 3 ? xs : ys);
      }
      settle(k);
    }

    function advance() {
      if (step === 6) iteration += 1;
      step = step === 6 ? 1 : step + 1;
      return step;
    }

    async function play() {
      const token = ++run;
      playing = true;
      playButton.textContent = 'Pause';
      while (playing && token === run) {
        await animate(advance(), token);
        if (token !== run) return;
        await hold(ITER_HOLD[step]);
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
      step = 0;
      iteration = 1;
      settle(0);
      show(0);
      play();
    });

    settle(0);
    show(0);
    whenVisible(figure, () => {
      if (autoplay && !playing && !reduced()) play();
    }, () => {
      if (playing) pause(false);
    });
  }

  /* ---------------------------------------------------------------------------
   * Figure 2: load balance under different permutations and cuts
   * ------------------------------------------------------------------------- */
  function balanceFigure(figure, body) {
    const N = 64;
    const BS = 8;
    const CELL = 5;
    const PAD = 10;
    const SIZE = N * CELL;

    // Synthetic LP-like pattern: a staircase, dense linking rows, dense columns.
    const gen = rng(7);
    const keys = new Set();
    const add = (i, j, p) => {
      if (gen() < p) keys.add(i * N + j);
    };
    for (let b = 0; b < N / BS; b++) {
      for (let i = BS * b; i < BS * b + BS; i++) {
        for (let j = BS * b; j < Math.min(N, BS * b + 12); j++) add(i, j, 0.34);
      }
    }
    for (let i = 0; i < 5; i++) for (let j = 0; j < 44; j++) add(i, j, 0.5);
    for (let j = 0; j < 4; j++) for (let i = 0; i < N; i++) add(i, j, 0.38);
    const nz = [...keys].map((k) => [Math.floor(k / N), k % N]);

    const identity = [...Array(N).keys()];
    // Each scheme gets its own generator so the shuffles stay fixed from page load to page load.
    const inverse = (p) => {
      const inv = [];
      p.forEach((v, i) => {
        inv[v] = i;
      });
      return inv;
    };
    const fullRand = rng(284);
    const full = [inverse(shuffle([...identity], fullRand)), inverse(shuffle([...identity], fullRand))];
    const blockRand = rng(284);
    const blockPerm = () => {
      const order = shuffle([...Array(N / BS).keys()], blockRand);
      const pos = [];
      order.forEach((b, k) => {
        pos[b] = k;
      });
      return identity.map((i) => pos[Math.floor(i / BS)] * BS + (i % BS));
    };
    const PERMS = { none: [identity, identity], full, block: [blockPerm(), blockPerm()] };

    function cutsFor(pr, pc, kind) {
      if (kind === 'uniform') return [N / 2, N / 2];
      const rowCount = Array(N).fill(0);
      const colCount = Array(N).fill(0);
      nz.forEach(([i, j]) => {
        rowCount[pr[i]] += 1;
        colCount[pc[j]] += 1;
      });
      const half = (counts) => {
        let acc = 0;
        let best = 1;
        let gap = Infinity;
        for (let p = 1; p < N; p++) {
          acc += counts[p - 1];
          const d = Math.abs(acc - nz.length / 2);
          if (d < gap) {
            gap = d;
            best = p;
          }
        }
        return best;
      };
      return [half(rowCount), half(colCount)];
    }

    const state = { order: 'none', cuts: 'uniform' };
    let touring = false;
    const controls = el('div', { class: 'dp-controls' }, body);
    const pick = (key) => (value) => {
      touring = false;
      state[key] = value;
      render();
    };
    const setOrder = choice(controls, 'Permutation', [['none', 'No permutation'], ['full', 'Full random'], ['block', 'Block random (B = 8)']], pick('order'));
    const setCuts = choice(controls, 'Partitioning', [['uniform', 'Uniform'], ['nnz', 'Nonzero-aware']], pick('cuts'));

    const stage = el('div', { class: 'dp-stage dp-stage--balance' }, body);
    const root = svg('svg', {
      viewBox: `0 0 ${SIZE + 2 * PAD} ${SIZE + 2 * PAD}`,
      class: 'dp-svg dp-svg--matrix',
      role: 'img',
      'aria-label': 'Sparse matrix with its nonzeros coloured by the device that owns them.',
    }, stage);
    svg('rect', { x: PAD, y: PAD, width: SIZE, height: SIZE, class: 'dp-matrix-bg' }, root);
    const blockGrid = svg('g', { class: 'dp-blockgrid' }, root);
    for (let k = 1; k < N / BS; k++) {
      const p = PAD + k * BS * CELL;
      svg('line', { x1: p, x2: p, y1: PAD, y2: PAD + SIZE }, blockGrid);
      svg('line', { y1: p, y2: p, x1: PAD, x2: PAD + SIZE }, blockGrid);
    }
    const dotLayer = svg('g', null, root);
    const jitter = rng(3);
    const dots = nz.map(([i, j]) => {
      const node = svg('circle', { r: 1.9, cx: 0, cy: 0, class: 'dp-bdot dp-q1' }, dotLayer);
      node.style.transitionDelay = `${Math.floor(jitter() * 180)}ms`;
      return { node, i, j };
    });
    const vCut = svg('line', { x1: 0, x2: 0, y1: PAD - 5, y2: PAD + SIZE + 5, class: 'dp-cut' }, root);
    const hCut = svg('line', { y1: 0, y2: 0, x1: PAD - 5, x2: PAD + SIZE + 5, class: 'dp-cut' }, root);
    const qLabels = [0, 1, 2, 3].map((q) => {
      const node = svg('text', { x: 0, y: 0, class: 'dp-qlabel' }, root);
      node.textContent = `GPU ${q + 1}`;
      return node;
    });

    const panel = el('div', { class: 'dp-panel' }, stage);
    el('p', { class: 'dp-panel__title', text: 'Nonzeros per device' }, panel);
    const bars = [0, 1, 2, 3].map((q) => {
      const row = el('div', { class: 'dp-hbar' }, panel);
      el('span', { class: 'dp-hbar__label', text: `GPU ${q + 1}` }, row);
      const track = el('span', { class: 'dp-hbar__track' }, row);
      const fill = el('span', { class: `dp-hbar__fill dp-fill-${q + 1}` }, track);
      const even = el('span', { class: 'dp-hbar__even', 'aria-hidden': 'true' }, track);
      const value = el('span', { class: 'dp-hbar__value' }, row);
      return { fill, even, value };
    });
    el('p', { class: 'dp-hbar__note', text: 'Dashed line: the average' }, panel);
    const stats = el('dl', { class: 'dp-stats' }, panel);
    el('dt', { text: 'Load imbalance (max ÷ average)' }, stats);
    const balanceValue = el('dd', null, stats);
    el('dt', { text: 'SpMV locality (neighbours on the same cache line)' }, stats);
    const localityValue = el('dd', null, stats);
    const caption = el('p', { class: 'dp-caption', 'aria-live': 'polite' }, body);

    const DESCRIPTIONS = {
      'none|uniform': 'The dense rows and columns all land on GPU 1.',
      'none|nnz': 'Nonzero-aware cuts balance each axis, but not the blocks.',
      'full|uniform': 'Balanced, but neighbouring nonzeros are scattered: locality drops.',
      'full|nnz': 'Still balanced, still scattered.',
      'block|uniform': 'Dense regions spread out, and each 8 × 8 block stays intact.',
      'block|nnz': 'Balanced and local: D-PDLP’s default.',
    };

    const maxShare = 216;
    function render() {
      setOrder(state.order);
      setCuts(state.cuts);
      const [pr, pc] = PERMS[state.order];
      const [rowCut, colCut] = cutsFor(pr, pc, state.cuts);
      root.classList.toggle('is-blocks', state.order === 'block');
      const counts = [0, 0, 0, 0];
      const rows = Array.from({ length: N }, () => []);
      for (const dot of dots) {
        const r = pr[dot.i];
        const c = pc[dot.j];
        const owner = (r >= rowCut ? 2 : 0) + (c >= colCut ? 1 : 0);
        counts[owner] += 1;
        rows[r].push(c);
        dot.node.style.transform = `translate(${PAD + (c + 0.5) * CELL}px, ${PAD + (r + 0.5) * CELL}px)`;
        dot.node.setAttribute('class', `dp-bdot dp-q${owner + 1}`);
      }
      vCut.style.transform = `translate(${PAD + colCut * CELL}px, 0px)`;
      hCut.style.transform = `translate(0px, ${PAD + rowCut * CELL}px)`;
      const corners = [[0, 0], [colCut, 0], [0, rowCut], [colCut, rowCut]];
      qLabels.forEach((label, q) => {
        label.style.transform = `translate(${PAD + corners[q][0] * CELL + 4}px, ${PAD + corners[q][1] * CELL + 12}px)`;
      });

      const share = nz.length / 4;
      bars.forEach((bar, q) => {
        bar.fill.style.width = `${(counts[q] / maxShare) * 100}%`;
        bar.even.style.left = `${(share / maxShare) * 100}%`;
        bar.value.textContent = counts[q];
      });
      balanceValue.textContent = `${(Math.max(...counts) / share).toFixed(2)}×`;
      let same = 0;
      let pairs = 0;
      for (const cols of rows) {
        cols.sort((a, b) => a - b);
        for (let k = 1; k < cols.length; k++) {
          pairs += 1;
          if (Math.floor(cols[k] / 8) === Math.floor(cols[k - 1] / 8)) same += 1;
        }
      }
      localityValue.textContent = `${Math.round((100 * same) / pairs)}%`;
      caption.textContent = DESCRIPTIONS[`${state.order}|${state.cuts}`];
    }

    render();

    const TOUR = [['none', 'uniform'], ['none', 'nnz'], ['full', 'uniform'], ['block', 'uniform'], ['block', 'nnz']];
    let toured = false;
    whenVisible(figure, async () => {
      if (toured || reduced()) return;
      toured = true;
      touring = true;
      for (const [order, cuts] of TOUR) {
        if (!touring) return;
        state.order = order;
        state.cuts = cuts;
        render();
        await hold(3200);
      }
      touring = false;
    });
  }

  /* ---------------------------------------------------------------------------
   * Figure 3: cost model explorer
   * ------------------------------------------------------------------------- */
  const INSTANCES = {
    mcf: { label: 'mcf_2500_100_500', m: 1512600, n: 126250100, nnz: 253750100, measured: { '1x8': 1.40346, '8x1': 8.82507 } },
    zib03: { label: 'zib03', m: 19731970, n: 29128799, nnz: 104422573, measured: { '2x4': 1.40449, '8x1': 2.24524 } },
    sdm: { label: 'sdm_50k_500k_15_10', m: 5500135, n: 10000000, nnz: 690000000, measured: { '2x4': 1.32819, '1x8': 1.26006, '8x1': 1.8142 } },
  };
  const TERMS = ['SpMV I/O', 'Vector I/O', 'Network payload', 'Topology latency'];

  function costModel(p, R, C) {
    const N = R * C;
    const Bmem = 3350e9;
    const Bnet = 450e9;
    return [
      (24 * p.nnz) / (Bmem * N),
      (90 * (p.n / C + p.m / R)) / Bmem,
      (16 * (p.n * (R - 1) + p.m * (C - 1))) / (N * Bnet),
      1e-5 * (Number(R > 1) + Number(C > 1)),
    ].map((seconds) => seconds * 1e3);
  }

  const sum = (values) => values.reduce((a, b) => a + b, 0);
  const shapesFor = (N) => [1, 2, 4, 8].filter((R) => R <= N && N % R === 0).map((R) => [R, N / R]);
  const millions = (v) => `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M`;

  const TERM_TEX = [
    '\\dfrac{\\mathcal{C}_{\\mathrm{spmv}}\\,\\mathrm{nnz}}{B_{\\mathrm{mem}}\\,N}',
    '\\dfrac{\\mathcal{C}_{\\mathrm{vec}}}{B_{\\mathrm{mem}}}\\,\\varphi',
    '\\dfrac{\\mathcal{C}_{\\mathrm{net}}}{B_{\\mathrm{net}}}\\Big(\\varphi - \\dfrac{m+n}{N}\\Big)',
    'n_{\\mathrm{hop}}\\,\\beta_{\\mathrm{sync}}\\,k',
  ];
  const TERM_TIPS = [
    'Both SpMV passes, $A\\bar x$ with CSR and $A^\\top y$ with CSC, stream every local nonzero as an FP64 value and an INT32 index: $\\mathcal{C}_{\\mathrm{spmv}} = 24$ bytes.',
    'Dimension-dependent traffic: row and column pointers, the primal and dual vectors read during SpMV, and the primal, dual, and Halpern updates. $\\mathcal{C}_{\\mathrm{vec}} = 90$ bytes is an aggregate coefficient; $\\varphi = n/|C| + m/|R|$ is the workload proxy.',
    'Two ring AllReduces, each a reduce-scatter and an all-gather. Each device sends $2L(K-1)/K$ FP64 elements per collective, so $\\mathcal{C}_{\\mathrm{net}} = 16$ bytes.',
    '$\\beta_{\\mathrm{sync}} = 10\\,\\mu\\mathrm{s}$ per collective, with $n_{\\mathrm{hop}} = 1$ within one NVLink domain; $k$ is the number of grid axes with more than one GPU.',
  ];
  const fmtMs = (v) => `${v.toFixed(3)} ms`;
  const fmtM = (v) => (v / 1e6).toFixed(2);

  function gridFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { inst: 'mcf', gpus: 8, sel: null };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setInst = choice(controls, 'Instance', Object.entries(INSTANCES).map(([key, p]) => [key, p.label]), (v) => {
      state.inst = v;
      state.sel = null;
      render();
    });
    const setGpus = choice(controls, 'GPUs', [1, 2, 4, 8].map((v) => [v, String(v)]), (v) => {
      state.gpus = v;
      state.sel = null;
      render();
    });
    const meta = el('p', { class: 'dp-meta' }, body);

    // The model as a live formula: one chip per term, with its value for the selected grid.
    const focus = (k) => {
      for (let i = 1; i <= 4; i++) figure.classList.toggle(`dp-focus-${i}`, i === k);
    };
    const formula = el('div', { class: 'dp-formula', role: 'group', 'aria-label': 'Cost model for the selected processor grid' }, body);
    const lhs = el('span', { class: 'dp-formula__side' }, formula);
    const chips = TERMS.map((name, k) => {
      const group = el('span', { class: 'dp-formula__term' }, formula);
      if (k > 0) el('span', { class: 'dp-formula__op', text: '+', 'aria-hidden': 'true' }, group);
      const chip = el('button', { type: 'button', class: `dp-chip dp-chip--${k + 1}` }, group);
      el('span', { class: 'dp-chip__name', text: name }, chip);
      tex(el('span', { class: 'dp-chip__tex' }, chip), TERM_TEX[k]);
      const value = el('b', { class: 'dp-chip__val', text: '–' }, chip);
      bindTip(chip, tip, () => rich(TERM_TIPS[k]));
      chip.addEventListener('pointerenter', () => focus(k + 1));
      chip.addEventListener('pointerleave', () => focus(0));
      chip.addEventListener('focus', () => focus(k + 1));
      chip.addEventListener('blur', () => focus(0));
      return { chip, value };
    });
    const totalBox = el('span', { class: 'dp-formula__side' }, formula);
    el('span', { class: 'dp-formula__op', text: '=', 'aria-hidden': 'true' }, totalBox);
    const total = el('b', { class: 'dp-formula__total', text: '–' }, totalBox);
    const phiLine = el('p', { class: 'dp-formula__note' }, body);

    legend(body, [['dp-sw-p1', TERMS[0]], ['dp-sw-p2', TERMS[1]], ['dp-sw-p3', TERMS[2]], ['dp-sw-p4', TERMS[3]], ['dp-sw-ref', 'one GPU']]);
    const rowsBox = el('div', { class: 'dp-srows' }, body);
    const summary = el('p', { class: 'dp-caption', 'aria-live': 'polite' }, body);

    const scales = {};
    for (const [key, p] of Object.entries(INSTANCES)) {
      let max = 0;
      for (const N of [1, 2, 4, 8]) for (const [R, C] of shapesFor(N)) max = Math.max(max, sum(costModel(p, R, C)));
      scales[key] = max * 1.04;
    }

    let rows = [];
    let builtFor = null;
    let seen = false;
    let results = [];

    function pick(key) {
      state.sel = key;
      render();
    }

    function showFormula(p, chosen, best) {
      tex(lhs, `T_{\\mathrm{step}}(${chosen.R},\\,${chosen.C}) =`);
      const dominant = chosen.terms.indexOf(Math.max(...chosen.terms));
      chosen.terms.forEach((v, k) => {
        const { chip, value } = chips[k];
        if (value.textContent !== fmtMs(v)) {
          value.textContent = fmtMs(v);
          value.classList.remove('is-tick');
          value.getBoundingClientRect();
          value.classList.add('is-tick');
        }
        chip.classList.toggle('is-dominant', k === dominant && v > 0);
      });
      total.textContent = fmtMs(chosen.total);
      const phi = p.n / chosen.C + p.m / chosen.R;
      phiLine.textContent = '';
      tex(el('span', null, phiLine), `\\varphi(${chosen.R},\\,${chosen.C}) = \\tfrac{n}{|C|} + \\tfrac{m}{|R|} = ${fmtM(p.n / chosen.C)}\\text{M} + ${fmtM(p.m / chosen.R)}\\text{M} = ${fmtM(phi)}\\text{M}`);
      const minPhi = Math.min(...results.map((r) => p.n / r.C + p.m / r.R));
      const notes = [];
      if (results.length > 1) notes.push(Math.abs(phi - minPhi) < 1 ? `the smallest over the ${results.length} grids` : `the smallest is ${fmtM(minPhi)}M`);
      notes.push(`largest term: ${TERMS[dominant]}`);
      if (chosen !== best) notes.push(`${(chosen.total / best.total).toFixed(2)}× the model-selected grid`);
      el('span', { class: 'dp-formula__aside', text: ` · ${notes.join(' · ')}` }, phiLine);
    }

    function render() {
      setInst(state.inst);
      setGpus(state.gpus);
      const p = INSTANCES[state.inst];
      meta.textContent = `m = ${millions(p.m)} rows · n = ${millions(p.n)} columns · nnz = ${millions(p.nnz)}`;
      results = shapesFor(state.gpus).map(([R, C]) => {
        const terms = costModel(p, R, C);
        return { R, C, key: `${R}x${C}`, terms, total: sum(terms) };
      });
      const one = sum(costModel(p, 1, 1));
      const best = results.reduce((a, b) => (b.total < a.total ? b : a));
      if (!results.some((r) => r.key === state.sel)) state.sel = best.key;
      const chosen = results.find((r) => r.key === state.sel);

      if (builtFor !== state.gpus) {
        rowsBox.textContent = '';
        rows = results.map((r) => {
          const row = stackRow(rowsBox, tip, [r.R, r.C], `${r.R} × ${r.C}`, '', focus);
          row.row.classList.add('dp-srow--pick');
          row.row.tabIndex = 0;
          row.row.setAttribute('role', 'button');
          row.row.addEventListener('click', () => pick(r.key));
          row.row.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              pick(r.key);
            }
          });
          return row;
        });
        builtFor = state.gpus;
      }
      rows.forEach((row, k) => {
        row.row.classList.toggle('is-selected', results[k].key === state.sel);
        row.row.setAttribute('aria-pressed', String(results[k].key === state.sel));
      });
      showFormula(p, chosen, best);

      const update = () => {
        const scale = scales[state.inst];
        results.forEach((r, k) => {
          const row = rows[k];
          fillRow(row, r.terms, scale, TERMS);
          row.total.textContent = `${r.total.toFixed(2)} ms`;
          row.subBox.textContent = results.length > 1 && r === best ? 'model-selected' : '';
          row.ref.style.left = `${(one / scale) * 100}%`;
          row.ref.hidden = state.gpus === 1;
          const measured = state.gpus === 8 ? p.measured[r.key] : null;
          row.note.textContent = measured ? `Measured on eight H100s: ${measured.toFixed(2)} ms` : '';
        });
      };
      if (seen) afterPaint(update);

      if (state.gpus === 1) {
        const [mat, vec] = costModel(p, 1, 1);
        summary.textContent = `One GPU: SpMV I/O is ${Math.round((100 * mat) / one)}% of the time, vector I/O ${Math.round((100 * vec) / one)}%.`;
        return;
      }
      let text = `Model-selected: ${best.R} × ${best.C}, ${(one / best.total).toFixed(2)}× faster than one GPU.`;
      if (state.gpus === 8) {
        const timed = Object.entries(p.measured).sort((a, b) => a[1] - b[1]);
        const [fastKey, fast] = timed[0];
        const [slowKey, slow] = timed[timed.length - 1];
        const label = (key) => key.replace('x', ' × ');
        text += ` Measured: ${label(fastKey)} is ${(slow / fast).toFixed(2)}× faster than ${label(slowKey)}.`;
      }
      summary.textContent = text;
    }

    render();
    whenVisible(figure, () => {
      if (seen) return;
      seen = true;
      render();
    });
  }

  /* ---------------------------------------------------------------------------
   * Figure 4: the speedup bound, term by term
   * ------------------------------------------------------------------------- */
  const BOUND_INSTANCES = {
    zib03: { ...INSTANCES.zib03, measured: { 4: 812 / 336, 8: 812 / 245 } },
    mcf: { ...INSTANCES.mcf, measured: { 4: 2943 / 935, 8: 2943 / 504 } },
    sdm: { ...INSTANCES.sdm, measured: { 4: 377 / 92, 8: 377 / 61 } },
  };
  const BOUND_N = [1, 2, 4, 8, 16, 32, 64];

  function boundParts(p, N) {
    const [mat1, vec1] = costModel(p, 1, 1);
    const T1 = mat1 + vec1;
    const rho = mat1 / T1;
    const Rs = Math.sqrt((N * p.m) / p.n);
    const Cs = Math.sqrt((N * p.n) / p.m);
    let phi;
    let form;
    if (Rs >= 1 && Cs >= 1) {
      phi = 2 * Math.sqrt((p.m * p.n) / N);
      form = 'balanced';
    } else if (Rs < 1) {
      phi = p.n / N + p.m;
      form = 'wide';
    } else {
      phi = p.m / N + p.n;
      form = 'tall';
    }
    const a = rho / N;
    const b = ((1 - rho) * phi) / (p.m + p.n);
    let best = Infinity;
    for (let R = 1; R <= N; R *= 2) best = Math.min(best, sum(costModel(p, R, N / R)));
    return { rho, phi, form, a, b, bound: 1 / (a + b), model: T1 / best, kappa: (2 * Math.sqrt(p.m * p.n)) / (p.m + p.n) };
  }

  function boundFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { inst: 'zib03', gpus: 8 };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setInst = choice(controls, 'Instance', Object.entries(BOUND_INSTANCES).map(([key, p]) => [key, p.label]), (v) => {
      state.inst = v;
      render();
    });
    const setGpus = choice(controls, 'N', BOUND_N.slice(1).map((v) => [v, String(v)]), (v) => {
      state.gpus = v;
      render();
    });

    const formula = el('div', { class: 'dp-formula', role: 'group', 'aria-label': 'Upper bound on the predicted speedup' }, body);
    const lhs = el('span', { class: 'dp-formula__side' }, formula);
    const frac = el('span', { class: 'dp-frac' }, formula);
    tex(el('span', { class: 'dp-frac__num' }, frac), '1');
    const den = el('span', { class: 'dp-frac__den' }, frac);
    const makeChip = (k, name, source, tipText, parent) => {
      const chip = el('button', { type: 'button', class: `dp-chip dp-chip--${k}` }, parent);
      el('span', { class: 'dp-chip__name', text: name }, chip);
      tex(el('span', { class: 'dp-chip__tex' }, chip), source);
      const value = el('b', { class: 'dp-chip__val', text: '–' }, chip);
      bindTip(chip, tip, () => rich(tipText));
      return { chip, value };
    };
    const chipA = makeChip(1, 'SpMV I/O share', '\\rho / N', 'SpMV I/O, the matrix-dependent term, decreases as $N^{-1}$. Here $\\rho = T_{\\mathrm{mat},1}/T_1$ is its share of the single-GPU time.', den);
    el('span', { class: 'dp-formula__op', text: '+', 'aria-hidden': 'true' }, den);
    const chipB = makeChip(2, 'Vector I/O share', '(1-\\rho)\\,\\dfrac{\\varphi^\\star}{m+n}', 'Vector I/O on the best grid. With an aspect-matched grid it scales as $O(N^{-1/2})$; for a highly elongated matrix on a $1 \\times N$ grid it decreases almost as $N^{-1}$.', den);
    const rhsBox = el('span', { class: 'dp-formula__side' }, formula);
    el('span', { class: 'dp-formula__op', text: '=', 'aria-hidden': 'true' }, rhsBox);
    const boundValue = el('b', { class: 'dp-formula__total', text: '–' }, rhsBox);

    const params = el('p', { class: 'dp-formula__note' }, body);
    const regime = el('p', { class: 'dp-regime', 'aria-live': 'polite' }, body);
    const tiles = el('div', { class: 'dp-tiles' }, body);
    const tile = (label) => {
      const box = el('div', { class: 'dp-tile' }, tiles);
      el('span', { class: 'dp-tile__label', text: label }, box);
      return el('b', { class: 'dp-tile__value', text: '–' }, box);
    };
    const tileBound = tile('Upper bound');
    const tileModel = tile('Full cost model, with network payload and latency');
    const tileMeasured = tile('Measured on H100s');

    legend(body, [
      ['dp-sw-line dp-sw-ideal', 'linear, S = N'],
      ['dp-sw-line dp-sw-p3', 'upper bound'],
      ['dp-sw-line dp-sw-p4', 'full cost model'],
      ['dp-sw-dot', 'measured'],
    ]);
    // A narrower drawing on phones keeps the axis labels readable.
    const narrow = body.clientWidth < 520;
    const W = narrow ? 420 : 640;
    const H = narrow ? 290 : 250;
    const M = { l: 40, r: narrow ? 84 : 96, t: 12, b: 36 };
    const PW = W - M.l - M.r;
    const PH = H - M.t - M.b;
    const xs = (N) => M.l + (Math.log2(N) / 6) * PW;
    const ys = (S) => M.t + PH * (1 - Math.log2(S) / 6);
    const stage = el('div', { class: 'dp-stage dp-stage--chart' }, body);
    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: `dp-svg${narrow ? ' dp-svg--narrow' : ''}`, role: 'img', 'aria-label': 'Speedup against the number of GPUs on log scales: linear speedup, the upper bound, the full model, and measurements.' }, stage);
    for (const s of [1, 2, 4, 8, 16, 32, 64]) {
      svg('line', { x1: M.l, x2: M.l + PW, y1: ys(s), y2: ys(s), class: s === 1 ? 'dp-axisline' : 'dp-gridline' }, root);
      svg('text', { x: M.l - 8, y: ys(s) + 4, 'text-anchor': 'end', class: 'dp-tick' }, root).textContent = `${s}×`;
    }
    for (const N of BOUND_N) svg('text', { x: xs(N), y: M.t + PH + 17, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = String(N);
    svg('text', { x: M.l + PW / 2, y: H - 2, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = 'Number of GPUs, N (log scale)';
    const rule = svg('line', { x1: 0, x2: 0, y1: M.t, y2: M.t + PH, class: 'dp-rule is-on dp-rule--pick' }, root);
    svg('path', { d: `M${xs(1)},${ys(1)} L${xs(64)},${ys(64)}`, class: 'dp-ideal' }, root);
    const boundPath = svg('path', { class: 'dp-series dp-s3' }, root);
    const modelPath = svg('path', { class: 'dp-series dp-s4' }, root);
    const measuredLayer = svg('g', null, root);
    const boundDot = svg('circle', { r: 5, class: 'dp-marker dp-m3' }, root);
    const modelDot = svg('circle', { r: 5, class: 'dp-marker dp-m4' }, root);
    const endLabels = svg('g', null, root);
    const hit = svg('rect', { x: M.l - 12, y: M.t, width: PW + 24, height: PH, class: 'dp-hit' }, root);
    const nearestN = (event) => {
      const box = root.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * W;
      return BOUND_N.reduce((best, N) => (Math.abs(xs(N) - x) < Math.abs(xs(best) - x) ? N : best), 1);
    };
    hit.addEventListener('pointermove', (event) => {
      const N = nearestN(event);
      const parts = boundParts(BOUND_INSTANCES[state.inst], N);
      const measured = BOUND_INSTANCES[state.inst].measured[N];
      tip.show(`<strong>N = ${N}</strong><span class="dp-tip__row">upper bound<b>${parts.bound.toFixed(2)}×</b></span><span class="dp-tip__row">full cost model<b>${parts.model.toFixed(2)}×</b></span>${measured ? `<span class="dp-tip__row">measured<b>${measured.toFixed(2)}×</b></span>` : ''}${N > 1 ? '<em class="dp-tip__hint">Click to select</em>' : ''}`, event.clientX, event.clientY);
    });
    hit.addEventListener('pointerleave', () => tip.hide());
    hit.addEventListener('click', (event) => {
      const N = nearestN(event);
      if (N > 1) {
        state.gpus = N;
        render();
      }
    });

    function render() {
      setInst(state.inst);
      setGpus(state.gpus);
      const p = BOUND_INSTANCES[state.inst];
      const N = state.gpus;
      const parts = boundParts(p, N);
      tex(lhs, `S(${N}) \\;\\le`);
      chipA.value.textContent = parts.a.toFixed(4);
      chipB.value.textContent = parts.b.toFixed(4);
      chipA.chip.classList.toggle('is-dominant', parts.a >= parts.b);
      chipB.chip.classList.toggle('is-dominant', parts.b > parts.a);
      boundValue.textContent = `${parts.bound.toFixed(2)}×`;

      let phiTex;
      if (parts.form === 'balanced') phiTex = `\\varphi^\\star = 2\\sqrt{mn/N} = ${fmtM(parts.phi)}\\text{M},\\quad \\kappa = ${parts.kappa.toFixed(3)}`;
      else if (parts.form === 'wide') phiTex = `N < n/m = ${(p.n / p.m).toFixed(1)},\\ \\text{so}\\ \\varphi^\\star = n/N + m = ${fmtM(parts.phi)}\\text{M}`;
      else phiTex = `N < m/n = ${(p.m / p.n).toFixed(1)},\\ \\text{so}\\ \\varphi^\\star = m/N + n = ${fmtM(parts.phi)}\\text{M}`;
      params.textContent = '';
      tex(el('span', null, params), `\\rho = ${parts.rho.toFixed(3)},\\quad ${phiTex}`);

      let tag;
      let text;
      if (parts.a >= parts.b) {
        tag = 'Matrix-dependent computation dominates';
        text = 'SpMV I/O dominates and falls as 1/N: near-linear speedup.';
      } else if (parts.form !== 'balanced') {
        tag = 'Highly elongated matrix';
        text = 'The matrix is highly elongated, so a 1 × N grid cuts vector I/O almost N-fold.';
      } else {
        tag = 'Vector operations dominate';
        text = 'Vector I/O dominates and falls only as 1/√N: speedup grows like √N.';
      }
      regime.textContent = '';
      el('span', { class: 'dp-regime__tag', text: tag }, regime);
      el('span', { text: ` ${text}` }, regime);
      if (parts.model < 1) el('span', { text: ' With latency included, more GPUs are slower.' }, regime);

      tileBound.textContent = `${parts.bound.toFixed(2)}×`;
      tileModel.textContent = `${parts.model.toFixed(2)}×`;
      const measured = p.measured[N];
      tileMeasured.textContent = measured ? `${measured.toFixed(2)}×` : '–';
      tileMeasured.classList.toggle('is-empty', !measured);

      const curve = (key) => `M${BOUND_N.map((n) => `${xs(n).toFixed(1)},${ys(boundParts(p, n)[key]).toFixed(1)}`).join(' L')}`;
      boundPath.setAttribute('d', curve('bound'));
      modelPath.setAttribute('d', curve('model'));
      rule.setAttribute('x1', xs(N));
      rule.setAttribute('x2', xs(N));
      boundDot.setAttribute('cx', xs(N));
      boundDot.setAttribute('cy', ys(parts.bound));
      modelDot.setAttribute('cx', xs(N));
      modelDot.setAttribute('cy', ys(parts.model));
      measuredLayer.textContent = '';
      for (const [n, s] of Object.entries({ 1: 1, ...p.measured })) {
        svg('circle', { cx: xs(Number(n)), cy: ys(s), r: 4.5, class: 'dp-measured' }, measuredLayer);
      }
      const last = boundParts(p, 64);
      const labels = [
        { text: 'linear', y: ys(64), cls: 'dp-endlabel dp-endlabel--muted' },
        { text: `bound ${last.bound.toFixed(1)}×`, y: ys(last.bound), cls: 'dp-endlabel' },
        { text: `model ${last.model.toFixed(1)}×`, y: ys(last.model), cls: 'dp-endlabel' },
      ].sort((a, b) => a.y - b.y);
      for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 15);
      endLabels.textContent = '';
      for (const label of labels) svg('text', { x: xs(64) + 10, y: label.y + 4, class: label.cls }, endLabels).textContent = label.text;
    }

    render();
  }

  /* ---------------------------------------------------------------------------
   * Figure 1: computation saved vs communication added when splitting over 8 GPUs
   * ------------------------------------------------------------------------- */
  // Square matrix with nnz / (m + n) = density, split over 8 GPUs on a fixed 2 x 4 grid.
  // The grid is fixed so the two curves stay smooth: switching to the per-size best grid
  // (1 x 8 below a few million nonzeros) would make both terms jump at the switch.
  function splitGain(nnz, density) {
    const m = nnz / density / 2;
    const p = { m, n: m, nnz };
    const one = costModel(p, 1, 1);
    const t = costModel(p, 2, 4);
    return { saved: one[0] + one[1] - t[0] - t[1], cost: t[2] + t[3] };
  }

  function breakEven(density) {
    let lo = 1e4;
    let hi = 1e10;
    for (let i = 0; i < 60; i++) {
      const mid = Math.sqrt(lo * hi);
      const g = splitGain(mid, density);
      if (g.saved > g.cost) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  const shortCount = (v) => (v >= 1e9 ? `${+(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : `${+(v / 1e3).toFixed(0)}K`);
  const shortTime = (ms) => (ms >= 1 ? `${+ms.toFixed(ms >= 10 ? 0 : 1)} ms` : ms >= 1e-3 ? `${+(ms * 1e3).toFixed(ms >= 0.01 ? 0 : 1)} µs` : `${+(ms * 1e3).toFixed(2)} µs`);

  function motiveFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { density: 8 };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setDensity = choice(controls, 'Nonzeros per row + column', [2, 4, 8, 16, 32].map((d) => [d, String(d)]), (v) => {
      state.density = v;
      render();
    });
    legend(body, [['dp-sw-line dp-sw-p1', 'computation saved'], ['dp-sw-line dp-sw-p3', 'communication added']]);

    const narrow = body.clientWidth < 520;
    const W = narrow ? 420 : 640;
    const H = narrow ? 330 : 300;
    const M = { l: 72, r: narrow ? 16 : 24, t: 14, b: 50 };
    const PW = W - M.l - M.r;
    const PH = H - M.t - M.b;
    const xs = (nnz) => M.l + ((Math.log10(nnz) - 5) / 5) * PW;
    const ys = (ms) => M.t + PH * (1 - (Math.log10(ms * 1e3) + 1) / 6);
    const stage = el('div', { class: 'dp-stage dp-stage--chart' }, body);
    const root = svg('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: `dp-svg${narrow ? ' dp-svg--narrow' : ''}`,
      role: 'img',
      'aria-label': 'Log-log chart of time per iteration against the number of nonzeros: computation saved by splitting over eight GPUs rises with problem size and overtakes the communication added at about two million nonzeros.',
    }, stage);

    const worth = svg('rect', { y: M.t, height: PH, class: 'dp-worth' }, root);
    for (let e = -1; e <= 5; e++) {
      svg('line', { x1: M.l, x2: M.l + PW, y1: ys(10 ** e / 1e3), y2: ys(10 ** e / 1e3), class: e === -1 ? 'dp-axisline' : 'dp-gridline' }, root);
      svg('text', { x: M.l - 8, y: ys(10 ** e / 1e3) + 4, 'text-anchor': 'end', class: 'dp-tick' }, root).textContent = shortTime(10 ** e / 1e3);
    }
    for (let e = 5; e <= 10; e++) {
      svg('text', { x: xs(10 ** e), y: M.t + PH + 17, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = shortCount(10 ** e);
    }
    svg('text', { x: M.l + PW / 2, y: H - 6, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = 'Nonzeros in A (log scale)';
    svg('text', { x: 12, y: M.t + PH / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${M.t + PH / 2})`, class: 'dp-tick' }, root).textContent = 'Time per iteration';

    // Where real problems sit.
    const marks = svg('g', { class: 'dp-marks' }, root);
    const markY = M.t + PH - 10;
    svg('line', { x1: xs(1e5), x2: xs(1e6), y1: markY, y2: markY, class: 'dp-mark-band' }, marks);
    svg('text', { x: (xs(1e5) + xs(1e6)) / 2, y: markY - 6, 'text-anchor': 'middle', class: 'dp-mark-label' }, marks).textContent = 'small MIPLIB';
    for (const [name, nnz, lift] of [['zib03', 104422573, 0], ['mcf', 253750100, 13], ['sdm', 690000000, 0]]) {
      svg('circle', { cx: xs(nnz), cy: markY, r: 3, class: 'dp-mark-dot' }, marks);
      svg('text', { x: xs(nnz), y: markY - 7 - lift, 'text-anchor': 'middle', class: 'dp-mark-label' }, marks).textContent = name;
    }

    const evenLine = svg('line', { y1: M.t, y2: M.t + PH, class: 'dp-even' }, root);
    const evenLabel = svg('text', { y: M.t + 14, class: 'dp-even-label' }, root);
    const worthLabel = svg('text', { x: M.l + PW - 8, y: M.t + PH - 44, 'text-anchor': 'end', class: 'dp-worth-label' }, root);
    worthLabel.textContent = 'worth splitting';
    const savedPath = svg('path', { class: 'dp-series dp-s1' }, root);
    const costPath = svg('path', { class: 'dp-series dp-s3' }, root);
    const savedLabel = svg('text', { class: 'dp-endlabel', 'text-anchor': 'end' }, root);
    const costLabel = svg('text', { class: 'dp-endlabel', 'text-anchor': 'start' }, root);
    const rule = svg('line', { y1: M.t, y2: M.t + PH, class: 'dp-rule' }, root);
    const hit = svg('rect', { x: M.l, y: M.t, width: PW, height: PH, class: 'dp-hit' }, root);
    const summary = el('p', { class: 'dp-caption', 'aria-live': 'polite' }, body);

    hit.addEventListener('pointermove', (event) => {
      const box = root.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * W;
      const nnz = 10 ** (5 + ((x - M.l) / PW) * 5);
      const g = splitGain(nnz, state.density);
      rule.setAttribute('x1', x);
      rule.setAttribute('x2', x);
      rule.classList.add('is-on');
      const verdict = g.saved > g.cost ? `saves ${(g.saved / g.cost).toFixed(1)}× what it costs` : `costs ${(g.cost / g.saved).toFixed(1)}× what it saves`;
      tip.show(`<strong>${shortCount(nnz)} nonzeros, 8 GPUs</strong><span class="dp-tip__row">computation saved<b>${shortTime(g.saved)}</b></span><span class="dp-tip__row">communication added<b>${shortTime(g.cost)}</b></span><em class="dp-tip__hint">Splitting ${verdict}.</em>`, event.clientX, event.clientY);
    });
    hit.addEventListener('pointerleave', () => {
      rule.classList.remove('is-on');
      tip.hide();
    });

    function render() {
      setDensity(state.density);
      const d = state.density;
      const pts = [];
      for (let k = 0; k <= 100; k++) {
        const nnz = 10 ** (5 + k * 0.05);
        pts.push([nnz, splitGain(nnz, d)]);
      }
      const path = (key) => `M${pts.map(([nnz, g]) => `${xs(nnz).toFixed(1)},${ys(Math.max(g[key], 1e-4)).toFixed(1)}`).join(' L')}`;
      savedPath.setAttribute('d', path('saved'));
      costPath.setAttribute('d', path('cost'));
      const even = breakEven(d);
      const ex = xs(even);
      evenLine.setAttribute('x1', ex);
      evenLine.setAttribute('x2', ex);
      evenLabel.setAttribute('x', ex + 6);
      evenLabel.textContent = `break-even ≈ ${shortCount(even)}`;
      worth.setAttribute('x', ex);
      worth.setAttribute('width', M.l + PW - ex);
      const end = splitGain(1e10, d);
      // Label each line where the other one cannot run into the text.
      const savedAt = 10 ** 8.9;
      savedLabel.setAttribute('x', xs(savedAt));
      savedLabel.setAttribute('y', ys(splitGain(savedAt, d).saved) - 10);
      savedLabel.textContent = 'computation saved';
      const costAt = 10 ** 7.1;
      costLabel.setAttribute('x', xs(costAt));
      costLabel.setAttribute('y', ys(splitGain(costAt, d).cost) + 20);
      costLabel.textContent = 'communication added';
      summary.textContent = `With ${d} nonzeros per row and column, splitting over eight GPUs pays off beyond about ${shortCount(even)} nonzeros, and on very large problems it saves ${(end.saved / end.cost).toFixed(1)}× more time than it costs.`;
    }

    render();
  }

  /* ---------------------------------------------------------------------------
   * Figure 5: speedup over one GPU
   * ------------------------------------------------------------------------- */
  const SCALING = [
    { short: 'sdm', label: 'sdm_50k_500k_15_10', times: [377, 92, 61] },
    { short: 'mcf', label: 'mcf_2500_100_500', times: [2943, 935, 504] },
    { short: 'zib03', label: 'zib03', times: [812, 336, 245] },
    { short: 'ds2', label: 'ds2 (unit commitment)', times: [1288, 691, 591] },
  ];
  const GPU_COUNTS = [1, 4, 8];

  function scalingFigure(figure, body) {
    const tip = tooltip(figure);
    legend(body, [
      ...SCALING.map((s, k) => [`dp-sw-line dp-sw-p${k + 1}`, s.label]),
      ['dp-sw-line dp-sw-ideal', 'linear speedup'],
    ]);
    const narrow = body.clientWidth < 520;
    const W = narrow ? 420 : 640;
    const H = 320;
    const M = { l: 40, r: narrow ? 92 : 132, t: 14, b: 40 };
    const PW = W - M.l - M.r;
    const PH = H - M.t - M.b;
    const xs = (g) => M.l + ((g - 1) / 7) * PW;
    const ys = (v) => M.t + PH * (1 - v / 8);
    const stage = el('div', { class: 'dp-stage dp-stage--chart' }, body);
    const root = svg('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: `dp-svg${narrow ? ' dp-svg--narrow' : ''}`,
      role: 'img',
      'aria-label': 'Line chart of speedup over one GPU at 1, 4, and 8 GPUs. sdm reaches 6.2 times, mcf 5.8, zib03 3.3, and ds2 2.2.',
    }, stage);

    for (const v of [0, 2, 4, 6, 8]) {
      svg('line', { x1: M.l, x2: M.l + PW, y1: ys(v), y2: ys(v), class: v === 0 ? 'dp-axisline' : 'dp-gridline' }, root);
      svg('text', { x: M.l - 8, y: ys(v) + 4, 'text-anchor': 'end', class: 'dp-tick' }, root).textContent = `${v}×`;
    }
    for (const g of GPU_COUNTS) {
      svg('text', { x: xs(g), y: M.t + PH + 18, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = String(g);
    }
    svg('text', { x: M.l + PW / 2, y: H - 4, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = 'Number of GPUs';

    const rule = svg('line', { x1: 0, x2: 0, y1: M.t, y2: M.t + PH, class: 'dp-rule' }, root);
    const ideal = svg('path', { d: `M${xs(1)},${ys(1)} L${xs(8)},${ys(8)}`, class: 'dp-ideal' }, root);
    const lines = [];
    const markers = [];
    SCALING.forEach((s, k) => {
      const speedups = s.times.map((t) => s.times[0] / t);
      const points = GPU_COUNTS.map((g, i) => [xs(g), ys(speedups[i])]);
      lines.push(svg('path', { d: `M${points.map((pt) => pt.join(',')).join(' L')}`, class: `dp-series dp-s${k + 1}` }, root));
      points.forEach(([x, y]) => markers.push(svg('circle', { cx: x, cy: y, r: 4.5, class: `dp-marker dp-m${k + 1}` }, root)));
    });

    // Direct labels at the right end, nudged apart where they would collide.
    const labels = SCALING.map((s, k) => ({ text: s.short, value: `${(s.times[0] / s.times[2]).toFixed(1)}×`, y: ys(s.times[0] / s.times[2]), k }));
    labels.push({ text: 'linear', value: '', y: ys(8), k: -1 });
    labels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 16);
    for (const label of labels) {
      const text = svg('text', { x: xs(8) + 12, y: label.y + 4, class: `dp-endlabel${label.k < 0 ? ' dp-endlabel--muted' : ''}` }, root);
      text.textContent = `${label.text} `;
      if (label.value) svg('tspan', { class: 'dp-endvalue' }, text).textContent = label.value;
    }

    const hit = svg('rect', { x: M.l - 10, y: M.t, width: PW + 20, height: PH, class: 'dp-hit' }, root);
    hit.addEventListener('pointermove', (event) => {
      const box = root.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * W;
      let nearest = 0;
      GPU_COUNTS.forEach((g, i) => {
        if (Math.abs(xs(g) - x) < Math.abs(xs(GPU_COUNTS[nearest]) - x)) nearest = i;
      });
      const g = GPU_COUNTS[nearest];
      rule.setAttribute('x1', xs(g));
      rule.setAttribute('x2', xs(g));
      rule.classList.add('is-on');
      const rowsHtml = SCALING.map((s, k) => `<span class="dp-tip__row"><span class="dp-swatch dp-sw-p${k + 1}"></span>${s.short}<b>${(s.times[0] / s.times[nearest]).toFixed(2)}×</b><em>${s.times[nearest]} s</em></span>`).join('');
      tip.show(`<strong>${g} GPU${g > 1 ? 's' : ''}</strong>${rowsHtml}`, event.clientX, event.clientY);
    });
    hit.addEventListener('pointerleave', () => {
      rule.classList.remove('is-on');
      tip.hide();
    });

    const details = el('details', { class: 'dp-data' }, body);
    el('summary', { text: 'Show the data' }, details);
    const table = el('table', null, details);
    const head = el('tr', null, el('thead', null, table));
    for (const h of ['Instance', '1 GPU (s)', '4 GPUs (s)', '8 GPUs (s)', 'Speedup on 8']) el('th', { text: h, scope: 'col' }, head);
    const tbody = el('tbody', null, table);
    for (const s of SCALING) {
      const tr = el('tr', null, tbody);
      el('th', { text: s.label, scope: 'row' }, tr);
      for (const t of s.times) el('td', { text: t.toLocaleString('en-US') }, tr);
      el('td', { text: `${(s.times[0] / s.times[2]).toFixed(2)}×` }, tr);
    }

    // Draw the lines when the chart scrolls into view; the dashed reference fades in.
    const paths = lines;
    if (!reduced()) {
      ideal.classList.add('is-hidden');
      paths.forEach((path) => {
        const length = path.getTotalLength();
        path.style.strokeDasharray = `${length}`;
        path.style.strokeDashoffset = `${length}`;
      });
      markers.forEach((m) => m.classList.add('is-hidden'));
    }
    let drawn = false;
    whenVisible(figure, () => {
      if (drawn || reduced()) return;
      drawn = true;
      ideal.classList.remove('is-hidden');
      paths.forEach((path, k) => {
        path.style.transition = `stroke-dashoffset 1.1s cubic-bezier(.4,0,.2,1) ${k * 160}ms`;
        path.style.strokeDashoffset = '0';
      });
      markers.forEach((m, k) => {
        m.style.transitionDelay = `${700 + Math.floor(k / 3) * 160}ms`;
        m.classList.remove('is-hidden');
      });
    });
  }

  /* ---------------------------------------------------------------------------
   * Figure 6: measured time per iteration on zib03
   * ------------------------------------------------------------------------- */
  const BREAKDOWN = [
    { shape: [1, 1], name: '1 GPU', sub: '', v: [2.468, 1.385, 0, 0.031], total: 3.885 },
    { shape: [2, 2], name: '2 × 2', sub: '4 GPUs', v: [0.836, 0.716, 0.767, 0.037], total: 2.356 },
    { shape: [1, 8], name: '1 × 8', sub: '8 GPUs', v: [0.55, 0.648, 0.719, 0.036], total: 1.954 },
    { shape: [2, 4], name: '2 × 4', sub: '8 GPUs', v: [0.478, 0.484, 0.704, 0.043], total: 1.71 },
  ];
  const ACTIVITIES = ['SpMV (all calls)', 'Other GPU kernels', 'NCCL', 'Copies and gaps'];

  function breakdownFigure(figure, body) {
    const tip = tooltip(figure);
    legend(body, [['dp-sw-p1', ACTIVITIES[0]], ['dp-sw-p2', ACTIVITIES[1]], ['dp-sw-p3', ACTIVITIES[2]], ['dp-sw-p4', ACTIVITIES[3]]]);
    const rowsBox = el('div', { class: 'dp-srows' }, body);
    const scale = 3.885 * 1.04;
    const rows = BREAKDOWN.map((b) => {
      const row = stackRow(rowsBox, tip, b.shape, b.name, b.sub);
      row.ref.hidden = true;
      row.total.textContent = `${b.total.toFixed(2)} ms`;
      return row;
    });
    const fill = () => rows.forEach((row, k) => fillRow(row, BREAKDOWN[k].v, scale, ACTIVITIES));
    let seen = false;
    whenVisible(figure, () => {
      if (seen) return;
      seen = true;
      afterPaint(fill);
    });
    if (reduced()) fill();
  }

  const FIGURES = {
    motive: motiveFigure,
    race: raceFigure,
    iteration: iterationFigure,
    balance: balanceFigure,
    grid: gridFigure,
    bound: boundFigure,
    scaling: scalingFigure,
    breakdown: breakdownFigure,
  };

  function init() {
    document.querySelectorAll('.dp-fig[data-dpdlp]').forEach((figure) => {
      const build = FIGURES[figure.dataset.dpdlp];
      const body = figure.querySelector('.dp-fig__body');
      if (!build || !body || figure.dataset.ready) return;
      figure.dataset.ready = 'true';
      // Place everything in its starting position without animating it there.
      figure.classList.add('dp-instant');
      build(figure, body);
      afterPaint(() => figure.classList.remove('dp-instant'));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
