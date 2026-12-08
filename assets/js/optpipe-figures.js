/* Interactive figures for the OptPipe blog post.
 * Each <figure class="dp-fig op-fig" data-optpipe="..."> is produced by layouts/shortcodes/optpipe-figure.html.
 * The frame, controls, legend and tooltip styles are shared with the D-PDLP figures (css/dpdlp-figures.css). */
(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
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
        else if (key === 'html') node.innerHTML = value;
        else node.setAttribute(key, value);
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function choice(parent, label, options, onPick) {
    const group = el('div', { class: 'dp-choice', role: 'group', 'aria-label': label }, parent);
    el('span', { class: 'dp-choice__label', text: label }, group);
    let buttons = [];
    const set = (current) => buttons.forEach(([value, button]) => button.setAttribute('aria-pressed', String(value === current)));
    set.options = (list) => {
      buttons.forEach(([, button]) => button.remove());
      buttons = list.map(([value, text]) => {
        const button = el('button', { type: 'button', class: 'dp-btn', 'aria-pressed': 'false', text }, group);
        button.addEventListener('click', () => onPick(value));
        return [value, button];
      });
    };
    set.options(options);
    return set;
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

  /* ---------------------------------------------------------------------------
   * Figure 1: four schedules of a toy pipeline under the same memory limit.
   * 4 GPUs, 8 micro-batches, F, B and W take one slot each, an offload or a reload takes two, and an
   * activation occupies one unit of memory from the start of its F to the end of its W, except while
   * offloaded. 1F1B is the rule; the other three are optimal in their class, solved exactly as a
   * time-indexed MILP with HiGHS and checked independently (scripts/optpipe_toy.py). Each GPU row is
   * its operations in time order ("F1" = forward of micro-batch 1) and their start slots; transfers
   * are [GPU, micro-batch, offload start, reload start], GPUs counted from 0.
   * ------------------------------------------------------------------------- */
  const TOY = {"4":{"1f1b":{"rows":["F1F2F3F4B1W1F5B2W2F6B3W3F7B4W4F8B5W5B6W6B7W7B8W8|0,1,2,3,7,8,9,10,11,12,13,14,15,16,17,18,19,20,22,23,25,26,28,29","F1F2F3B1W1F4B2W2F5B3W3F6B4W4F7B5W5F8B6W6B7W7B8W8|1,2,3,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,24,25,27,28","F1F2B1W1F3B2W2F4B3W3F5B4W4F6B5W5F7B6W6F8B7W7B8W8|2,3,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,26,27","F1B1W1F2B2W2F3B3W3F4B4W4F5B5W5F6B6W6F7B7W7F8B8W8|3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26"],"tr":[]},"none":{"rows":["F1F2F3F4B1W1F5B2W2B3F6W3B4F7W4F8B5W5B6W6B7W7B8W8|0,1,2,4,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26","F1F2F3F4B1W1B2W2B3F5B4F6W3W4F7B5F8B6W5B7W6B8W7W8|1,2,3,5,6,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26","F1F2F3B1F4W1B2W2B3W3B4F5W4F6B5F7B6F8B7W5B8W6W7W8|2,3,4,5,6,7,8,9,10,11,12,13,14,16,17,18,19,20,21,22,23,24,25,26","F1B1F2F3B2F4B3W1B4W2W3W4F5B5F6B6F7B7F8B8W5W6W7W8|3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26"],"tr":[]},"all":{"rows":["F1F2F3F4F5F6B1W1B2W2F7F8B3W3B4W4B5W5B6B7W6W7B8W8|0,2,3,4,5,7,11,12,13,14,15,22,24,27,29,30,31,32,33,34,35,36,37,38","F1F2F3F4F5B1B2F6W1B3F7W2B4W3F8W4B5W5B6B7W6W7B8W8|1,3,4,5,6,10,12,15,16,20,23,25,26,27,28,29,30,31,32,33,34,35,36,38","F1F2F3F4B1W1B2W2F5B3F6W3F7B4W4B5F8B6B7W5W6B8W7W8|2,4,5,6,9,10,11,13,14,15,16,21,24,25,26,29,30,31,32,33,34,35,36,37","F1B1F2W1B2F3B3W2W3F4B4W4F5F6B5F7W5B6B7W6F8B8W7W8|3,4,5,6,7,8,9,10,11,17,18,19,20,21,23,25,27,28,29,30,31,32,33,35"],"tr":[[0,1,1,9],[0,2,3,11],[0,3,20,22],[0,4,5,13],[0,5,7,24],[0,6,18,30],[0,7,16,32],[0,8,26,28],[1,1,2,8],[1,2,4,10],[1,3,12,16],[1,4,6,19],[1,5,14,26],[1,6,21,28],[1,7,24,30],[1,8,32,34],[2,1,3,7],[2,2,5,9],[2,3,11,13],[2,4,19,23],[2,5,15,17],[2,6,21,29],[2,7,25,27],[2,8,31,33]]},"opt":{"rows":["F1F2F3F4B1W1F5B2W2B3F6W3B4F7W4F8B5W5B6W6B7W7B8W8|0,1,2,4,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26","F1F2F3F4B1W1B2W2B3F5B4F6W3W4F7B5F8B6W5B7W6B8W7W8|1,2,3,5,6,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26","F1F2F3B1F4W1B2W2B3W3B4F5W4F6B5F7B6F8B7W5B8W6W7W8|2,3,4,5,6,7,8,9,10,11,12,13,14,16,17,18,19,20,21,22,23,24,25,26","F1B1F2F3B2F4B3W1B4W2W3W4F5B5F6B6F7B7F8B8W5W6W7W8|3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26"],"tr":[]}},"3":{"1f1b":{"rows":["F1F2F3F4B1W1F5B2W2F6B3W3F7B4W4F8B5W5B6W6B7W7B8W8|0,1,2,3,7,8,9,10,11,12,13,14,15,16,17,18,19,20,22,23,25,26,28,29","F1F2F3B1W1F4B2W2F5B3W3F6B4W4F7B5W5F8B6W6B7W7B8W8|1,2,3,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,24,25,27,28","F1F2B1W1F3B2W2F4B3W3F5B4W4F6B5W5F7B6W6F8B7W7B8W8|2,3,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,26,27","F1B1W1F2B2W2F3B3W3F4B4W4F5B5W5F6B6W6F7B7W7F8B8W8|3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26"],"tr":[]},"none":{"rows":["F1F2F3B1W1F4B2W2F5B3W3F6B4W4F7B5W5F8B6W6B7W7B8W8|0,2,3,7,8,9,10,11,12,13,14,15,17,18,19,20,21,22,25,26,27,28,29,30","F1F2F3B1W1B2F4B3W2F5W3B4W4F6B5F7W5F8B6W6B7W7B8W8|1,3,4,6,8,9,10,11,12,13,14,16,17,18,19,20,22,23,24,25,26,27,28,30","F1F2B1F3W1B2W2B3W3F4F5B4W4B5W5F6F7B6F8B7W6B8W7W8|2,4,5,6,7,8,9,10,11,12,14,15,17,18,19,20,22,23,24,25,26,27,29,30","F1B1F2W1B2F3B3W2W3F4B4F5W4B5W5F6B6F7B7F8B8W6W7W8|3,4,5,6,7,8,9,10,11,13,14,15,16,17,20,21,22,23,24,25,26,28,29,30"],"tr":[]},"all":{"rows":["F1F2F3F4F5F6B1W1F7B2W2F8B3B4B5W3W4W5B6B7W6W7B8W8|0,2,3,4,6,7,11,12,13,16,17,18,25,26,27,28,29,30,33,34,35,36,37,38","F1F2F3F4B1W1F5B2W2F6B3W3F7F8B4B5W4W5B6B7W6B8W7W8|1,3,4,8,9,10,11,12,13,14,16,17,19,21,25,26,29,31,32,33,35,36,37,38","F1F2F3B1W1F4B2W2F5B3W3F6F7B4B5W4F8W5B6W6B7B8W7W8|2,4,5,8,9,10,11,12,13,15,18,19,20,24,25,26,27,28,29,30,32,35,37,38","F1B1F2W1B2W2F3B3W3F4B4F5B5W4F6W5B6W6F7B7F8B8W7W8|3,4,5,6,7,8,9,10,11,12,13,14,15,19,20,21,22,23,24,28,29,30,31,32"],"tr":[[0,1,1,9],[0,2,3,13],[0,3,15,21],[0,4,5,17],[0,5,7,25],[0,6,11,29],[0,7,23,31],[0,8,19,33],[1,1,2,6],[1,2,4,10],[1,3,8,14],[1,4,18,20],[1,5,12,24],[1,6,16,28],[1,7,26,30],[1,8,22,34],[2,1,3,5],[2,2,7,9],[2,3,11,13],[2,4,17,19],[2,5,15,23],[2,6,25,27],[2,7,21,29],[2,8,31,33]]},"opt":{"rows":["F1F2F3F4B1W1B2W2F5B3W3F6F7B4W4F8B5W5B6W6B7W7B8W8|0,1,2,6,7,8,9,10,11,12,13,14,15,17,18,19,20,21,22,23,24,25,26,27","F1F2F3B1W1B2F4W2B3F5W3B4F6W4F7B5W5F8B6W6B7W7B8W8|1,2,3,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26","F1F2F3B1W1B2W2B3F4W3B4F5W4F6B5W5F7B6F8B7W6B8W7W8|2,3,4,5,6,7,8,9,10,11,13,14,15,16,17,18,19,20,21,22,23,24,26,27","F1B1F2B2F3B3W1W2F4B4W3W4F5B5F6B6W5F7B7F8B8W6W7W8|3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26"],"tr":[[0,3,4,9],[0,5,13,18],[0,7,16,22]]}}};
  const GPUS = 4;
  const MICRO = 8;
  const XFER = 2;                 // slots per offload or reload
  const UNLIMITED = 27;           // optimal makespan with unlimited memory
  const AXIS = 40;                // slots on the time axis
  const LIMITS = [[4, '4 activations'], [3, '3 activations']];
  const PLANS = [['1f1b', '1F1B'], ['none', 'No offloading'], ['all', 'Offload everything'], ['opt', 'OptPipe']];
  const OP_NAME = { F: 'forward (F)', B: 'backward for activations (B)', W: 'backward for weights (W)' };

  function parseToy(entry) {
    const ops = [];
    entry.rows.forEach((row, s) => {
      const [seq, times] = row.split('|');
      const slots = times.split(',').map(Number);
      [...seq.matchAll(/([FBW])(\d+)/g)].forEach((m, k) => ops.push({ s, c: m[1], j: Number(m[2]), t: slots[k] }));
    });
    const transfers = entry.tr.map(([s, j, o, r]) => ({ s, j, o, r }));
    const span = Math.max(...ops.map((o) => o.t)) + 1;
    const at = new Map(ops.map((o) => [`${o.s}${o.c}${o.j}`, o.t]));
    const held = [];
    const idle = [];
    for (let s = 0; s < GPUS; s++) {
      const row = [];
      for (let t = 0; t < span; t++) {
        let n = 0;
        for (let j = 1; j <= MICRO; j++) {
          if (at.get(`${s}F${j}`) <= t && t <= at.get(`${s}W${j}`)) {
            const x = transfers.find((tr) => tr.s === s && tr.j === j);
            if (!(x && x.o + XFER <= t && t < x.r)) n++;
          }
        }
        row.push(n);
      }
      held.push(row);
      idle.push(span - ops.filter((o) => o.s === s).length);
    }
    return { ops, transfers, span, held, peak: held.map((row) => Math.max(...row)), idle: idle.reduce((a, b) => a + b, 0) };
  }

  function scheduleText(plan, limit, d) {
    const peak = Math.max(...d.peak);
    const gpus = [...new Set(d.transfers.map((t) => t.s + 1))];
    const where = gpus.length === 1 ? `all on GPU ${gpus[0]}` : `on GPUs ${gpus.join(', ')}`;
    switch (plan) {
      case '1f1b':
        return peak > limit
          ? `1F1B takes ${d.span} slots, but it holds <strong>${peak} activations</strong> on GPU 1 and only ${limit} fit. It runs out of memory.`
          : `1F1B fits: it holds at most ${peak} activations, on GPU 1. It takes <strong>${d.span} slots</strong>.`;
      case 'none':
        return d.span === UNLIMITED
          ? `Without offloading, the best schedule takes <strong>${d.span} slots</strong>, as fast as with unlimited memory.`
          : `Without offloading, the best schedule that fits takes <strong>${d.span} slots</strong>. GPU 1 cannot start more forward passes, so the GPUs after it wait.`;
      case 'all':
        return `Offloading every activation saves memory, but each micro-batch needs two transfers on the link, and transfers are slower than compute. The best such schedule takes <strong>${d.span} slots</strong>.`;
      default:
        return d.transfers.length
          ? `OptPipe offloads only <strong>${d.transfers.length} activations</strong>, ${where}, which holds its activations the longest. It takes <strong>${d.span} slots</strong>, ${d.span - UNLIMITED === 1 ? 'one slot' : `${d.span - UNLIMITED} slots`} more than with unlimited memory.`
          : `With room for ${limit} activations, OptPipe offloads nothing: the best schedule without offloading already fits. It takes <strong>${d.span} slots</strong>.`;
    }
  }

  function schedulesFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { limit: 3, plan: 'opt' };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setLimit = choice(controls, 'Memory per GPU', LIMITS, (v) => {
      state.limit = v;
      render();
    });
    const setPlan = choice(controls, 'Schedule', PLANS, (v) => {
      state.plan = v;
      render();
    });
    const stats = el('dl', { class: 'op-stats' }, body);
    const stage = el('div', { class: 'op-stage' }, body);
    legend(body, [['op-sw-F', 'forward (F)'], ['op-sw-B', 'backward, activations (B)'], ['op-sw-W', 'backward, weights (W)'],
      ['op-sw-off', 'offload to CPU'], ['op-sw-re', 'reload'], ['op-sw-mem', 'activations held']]);
    const caption = el('p', { class: 'dp-caption op-caption', 'aria-live': 'polite' }, body);

    // Layout, in SVG units.
    const W = 680;
    const LX = 60;
    const SW = (W - LX - 16) / AXIS;
    const TOP = 30;
    const ROW = 66;
    const LANE = 19;
    const XY = LANE + 4;          // transfer lane, below the blocks
    const XH = 7;
    const MY = XY + XH + 5;       // memory chart
    const MH = 18;
    const MMAX = 4;
    const H = TOP + GPUS * ROW + 22;
    const X = (t) => LX + t * SW;
    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dp-svg op-svg', role: 'img' }, stage);
    const back = svg('g', null, root);
    const marks = svg('g', null, root);
    const blocks = svg('g', null, root);
    const front = svg('g', null, root);

    // Static frame: lanes, GPU labels, time axis.
    for (let s = 0; s < GPUS; s++) {
      const y = TOP + s * ROW;
      svg('rect', { x: X(0), y, width: AXIS * SW, height: LANE, rx: 3, class: 'op-lane' }, back);
      svg('text', { x: LX - 10, y: y + LANE / 2 + 4, 'text-anchor': 'end', class: 'op-gpu' }, back).textContent = `GPU ${s + 1}`;
      svg('text', { x: LX - 10, y: y + MY + MH - 3, 'text-anchor': 'end', class: 'dp-tick op-small' }, back).textContent = 'memory';
      svg('line', { x1: X(0), x2: X(AXIS), y1: y + MY + MH, y2: y + MY + MH, class: 'op-base' }, back);
    }
    const axisY = TOP + GPUS * ROW - 6;
    for (let t = 0; t <= AXIS; t += 5) {
      svg('line', { x1: X(t), x2: X(t), y1: axisY, y2: axisY + 4, class: 'op-base' }, back);
      svg('text', { x: X(t), y: axisY + 16, 'text-anchor': 'middle', class: 'dp-tick' }, back).textContent = t;
    }
    svg('text', { x: X(AXIS), y: axisY + 16, 'text-anchor': 'end', class: 'dp-tick op-small', dx: -16 }, back).textContent = 'time slot';
    svg('line', { x1: X(UNLIMITED), x2: X(UNLIMITED), y1: TOP - 8, y2: axisY, class: 'op-ref' }, back);
    svg('text', { x: X(UNLIMITED) - 4, y: TOP - 12, 'text-anchor': 'end', class: 'dp-tick op-small' }, back).textContent = `unlimited memory: ${UNLIMITED}`;

    // One block per operation, kept across schedules so it slides to its new slot.
    const blockOf = new Map();
    for (let s = 0; s < GPUS; s++) {
      for (let j = 1; j <= MICRO; j++) {
        for (const c of 'FBW') {
          const g = svg('g', { class: `op-block op-${c}`, tabindex: 0 }, blocks);
          svg('rect', { x: 0.75, y: 0, width: SW - 1.5, height: LANE, rx: 2.5 }, g);
          svg('text', { x: SW / 2, y: LANE / 2 + 3.6, 'text-anchor': 'middle' }, g).textContent = j;
          const key = `${s}${c}${j}`;
          blockOf.set(key, g);
          bindTip(g, tip, () => {
            const op = state.data.ops.find((o) => `${o.s}${o.c}${o.j}` === key);
            const tr = state.data.transfers.find((x) => x.s === s && x.j === j);
            return `<strong>GPU ${s + 1} · micro-batch ${j}</strong><span class="dp-tip__row">${OP_NAME[c]}<b>slot ${op.t}</b></span>`
              + (tr && c === 'F' ? `<em class="dp-tip__hint">Offloaded in slots ${tr.o}–${tr.o + XFER - 1}, reloaded in slots ${tr.r}–${tr.r + XFER - 1}.</em>` : '');
          });
        }
      }
    }

    function render() {
      setLimit(state.limit);
      setPlan(state.plan);
      const d = parseToy(TOY[state.limit][state.plan]);
      state.data = d;
      for (const op of d.ops) {
        blockOf.get(`${op.s}${op.c}${op.j}`).style.transform = `translate(${X(op.t).toFixed(1)}px, ${TOP + op.s * ROW}px)`;
      }
      marks.textContent = '';
      front.textContent = '';
      const over = d.peak.some((p) => p > state.limit);
      for (let s = 0; s < GPUS; s++) {
        const y = TOP + s * ROW;
        // Memory: a step area of the activations held, the limit, and anything above it.
        const ys = (v) => y + MY + MH - (v / MMAX) * MH;
        let path = `M${X(0)} ${ys(0)}`;
        d.held[s].forEach((v, t) => { path += `V${ys(v).toFixed(1)}H${X(t + 1).toFixed(1)}`; });
        path += `V${ys(0)}Z`;
        svg('path', { d: path, class: 'op-mem' }, marks);
        d.held[s].forEach((v, t) => {
          if (v > state.limit) svg('rect', { x: X(t), y: ys(v), width: SW, height: ys(state.limit) - ys(v), class: 'op-over' }, marks);
        });
        svg('line', { x1: X(0), x2: X(AXIS), y1: ys(state.limit), y2: ys(state.limit), class: 'op-limit' }, marks);
        // Transfers on this GPU's link.
        for (const tr of d.transfers.filter((x) => x.s === s)) {
          for (const [t0, cls, name] of [[tr.o, 'op-off', 'Offload'], [tr.r, 'op-re', 'Reload']]) {
            const r = svg('rect', { x: X(t0) + 0.75, y: y + XY, width: XFER * SW - 1.5, height: XH, rx: 2, class: `op-xfer ${cls}`, tabindex: 0 }, marks);
            bindTip(r, tip, () => `<strong>${name} · GPU ${s + 1}</strong><span class="dp-tip__row">micro-batch ${tr.j}<b>slots ${t0}–${t0 + XFER - 1}</b></span>`);
          }
        }
      }
      if (over) svg('text', { x: X(d.span) + 6, y: TOP + MY + 8, class: 'op-oom' }, front).textContent = 'out of memory';
      svg('line', { x1: X(d.span), x2: X(d.span), y1: TOP - 8, y2: axisY, class: 'op-end' }, front);
      svg('text', { x: X(d.span) + 4, y: TOP - 12, class: 'op-endlabel' }, front).textContent = `${d.span} slots`;
      root.setAttribute('aria-label', `${PLANS.find(([k]) => k === state.plan)[1]} with room for ${state.limit} activations per GPU: ${d.span} time slots, ${d.transfers.length} activations offloaded.`);

      stats.textContent = '';
      const total = GPUS * d.span;
      for (const [name, value, bad] of [
        ['Time', `${d.span} slots`],
        ['Idle', `${Math.round((100 * d.idle) / total)}%`],
        ['Offloaded', `${d.transfers.length} of ${GPUS * MICRO}`],
        ['Peak memory', over ? `${Math.max(...d.peak)} of ${state.limit}` : `${Math.max(...d.peak)} of ${state.limit}`, over],
      ]) {
        const item = el('div', { class: `op-stat${bad ? ' is-bad' : ''}` }, stats);
        el('dt', { text: name }, item);
        el('dd', { text: value }, item);
      }
      caption.innerHTML = scheduleText(state.plan, state.limit, d);
    }

    render();
  }

  /* ---------------------------------------------------------------------------
   * Figure 2: time per iteration in ms (paper, Table 1). Columns: 1F1B, 1F1B-I, ZB, ZB-V, PipeOffload,
   * OptPipe; null = out of memory.
   * ------------------------------------------------------------------------- */
  const N = null;
  const RESULTS = [
    { model: '1.5B', gpus: 4, micro: 8, rows: [[4, 1423.24, 2193.50, 1254.61, 1363.93, 1651.83, 1283.00], [8, 1475.22, 2218.30, 1312.17, 1375.72, 2025.03, 1302.40], [16, 1579.51, N, N, 1517.89, 4184.03, 1674.37], [24, N, N, N, N, 5402.70, 2517.53], [32, N, N, N, N, 7176.87, 4361.82]] },
    { model: '1.5B', gpus: 4, micro: 16, rows: [[4, 1949.70, 2034.90, 1851.26, 2098.33, 4028.40, 2389.93], [8, 1883.20, 1996.70, 1962.40, 2112.65, 4006.87, 2350.43], [16, 2689.30, N, N, N, 6911.27, 2951.70], [32, N, N, N, N, 10321.45, 7135.41]] },
    { model: '3.6B', gpus: 4, micro: 8, rows: [[4, 1157.43, 1146.40, 1106.40, 1189.70, 1938.73, 1358.53], [8, 1540.00, 2791.40, 1507.40, 1368.70, 2994.23, 1588.50], [16, N, N, N, N, 5123.34, 2144.76]] },
    { model: '3.6B', gpus: 4, micro: 16, rows: [[4, 1632.40, 1612.45, 1493.45, 1579.43, 2609.03, 1828.23], [8, 1977.22, 2011.13, N, 1994.32, 4029.46, 2137.71], [16, N, N, N, N, 6894.68, 2886.29]] },
    { model: '7.1B', gpus: 8, micro: 16, rows: [[1, 1983.40, 2192.00, 1927.50, 2826.40, 3033.87, 1929.87], [2, 2147.00, 2526.10, 2029.50, 2974.30, 3741.43, 2369.13], [4, 2198.30, 2608.60, 2305.80, 2997.30, 5345.13, 2767.60], [8, N, N, N, N, 7131.31, 3913.10], [16, N, N, N, N, 15152.12, 11747.92]] },
    { model: '7.1B', gpus: 8, micro: 32, rows: [[1, 3709.30, 4007.45, 3662.90, 4808.90, 5796.67, 4470.33], [2, 3836.60, 4235.90, 3730.20, 4909.10, 5878.30, 4639.87], [4, 3843.10, 4543.70, 3723.70, 5053.50, 10012.23, 4666.33], [8, N, N, N, N, 20981.80, 15793.80], [16, N, N, N, N, 41254.60, 31445.20]] },
    { model: '14.2B', gpus: 16, micro: 32, rows: [[1, 2744.34, 3054.29, 2591.14, 3676.36, 3971.16, 2602.56], [2, 2857.77, 3506.94, 2785.44, 4108.14, 4983.86, 2812.45], [4, 3047.62, 3412.21, 3058.63, 4115.23, 7446.86, 3124.42], [8, N, N, N, N, 34134.23, 20140.23], [16, N, N, N, N, 42156.53, 35175.32]] },
    { model: '14.2B', gpus: 16, micro: 64, rows: [[1, 5020.38, 5352.19, 4845.31, 6322.89, 8047.44, 5031.53], [2, 5160.82, 5885.96, 5187.24, 6684.25, 8145.83, 5123.43], [4, 5034.34, 6131.95, 5130.98, 6972.76, 13281.90, 5082.24], [8, N, N, N, N, 41589.35, 31593.20], [16, N, N, N, N, 50124.41, 41679.20]] },
  ];
  const BASELINES = ['1F1B', 'interleaved 1F1B', 'Zero Bubble', 'Zero Bubble V'];
  const MODELS = [...new Set(RESULTS.map((r) => r.model))];
  const secs = (ms) => (ms / 1000).toFixed(ms >= 10000 ? 1 : 2);

  function resultsFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { model: '1.5B', micro: 8 };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setModel = choice(controls, 'Model', MODELS.map((m) => [m, `${m} · ${RESULTS.find((r) => r.model === m).gpus} GPUs`]), (v) => {
      state.model = v;
      state.micro = RESULTS.find((r) => r.model === v).micro;
      render();
    });
    const setMicro = choice(controls, 'Micro-batches', [], (v) => {
      state.micro = v;
      render();
    });
    const stage = el('div', { class: 'op-chart' }, body);
    legend(body, [['dp-sw-line dp-sw-p3', 'without offloading (best of four)'], ['dp-sw-line dp-sw-p2', 'PipeOffload'], ['dp-sw-line dp-sw-p1', 'OptPipe']]);
    const caption = el('p', { class: 'dp-caption op-caption', 'aria-live': 'polite' }, body);
    const data = el('details', { class: 'dp-data' }, body);
    el('summary', { text: 'Show the numbers' }, data);
    const table = el('table', null, data);

    function render() {
      setModel(state.model);
      setMicro.options(RESULTS.filter((r) => r.model === state.model).map((r) => [r.micro, String(r.micro)]));
      setMicro(state.micro);
      const cfg = RESULTS.find((r) => r.model === state.model && r.micro === state.micro);
      const rows = cfg.rows.map(([size, ...v]) => {
        const fits = v.slice(0, 4).map((x, k) => [x, k]).filter(([x]) => x != null);
        const best = fits.length ? fits.reduce((a, b) => (b[0] < a[0] ? b : a)) : null;
        return { size, best: best ? best[0] : null, bestName: best ? BASELINES[best[1]] : null, offload: v[4], opt: v[5], all: v };
      });

      // Chart.
      stage.textContent = '';
      const W = 680;
      const H = 300;
      const M = { l: 56, r: 128, t: 18, b: 40 };
      const PW = W - M.l - M.r;
      const PH = H - M.t - M.b;
      const max = Math.max(...rows.map((r) => r.offload)) * 1.08;
      const step = [0.5, 1, 2, 5, 10, 20].find((s) => max / 1000 / s <= 6);
      const xs = (k) => M.l + (rows.length === 1 ? PW / 2 : (k / (rows.length - 1)) * PW);
      const ys = (ms) => M.t + PH - (ms / max) * PH;
      const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dp-svg', role: 'img',
        'aria-label': `Time per iteration of ${cfg.model} on ${cfg.gpus} GPUs with ${cfg.micro} micro-batches, by micro-batch size.` }, stage);
      for (let v = 0; v * 1000 <= max; v += step) {
        svg('line', { x1: M.l, x2: M.l + PW, y1: ys(v * 1000), y2: ys(v * 1000), class: 'op-grid' }, root);
        svg('text', { x: M.l - 8, y: ys(v * 1000) + 4, 'text-anchor': 'end', class: 'dp-tick' }, root).textContent = `${v} s`;
      }
      rows.forEach((r, k) => {
        svg('text', { x: xs(k), y: M.t + PH + 18, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = r.size;
      });
      svg('text', { x: M.l + PW / 2, y: H - 4, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = 'micro-batch size';
      // Where every schedule without offloading runs out of memory.
      const firstOom = rows.findIndex((r) => r.best == null);
      if (firstOom >= 0) {
        const x0 = firstOom === 0 ? M.l : (xs(firstOom - 1) + xs(firstOom)) / 2;
        svg('rect', { x: x0, y: M.t, width: M.l + PW - x0 + 10, height: PH, class: 'op-oomband' }, root);
        svg('text', { x: x0 + 8, y: M.t + 14, class: 'dp-tick op-oomtext' }, root).textContent = 'out of memory without offloading';
      }
      const series = [
        ['best', 3, 'without offloading'],
        ['offload', 2, 'PipeOffload'],
        ['opt', 1, 'OptPipe'],
      ];
      const ends = [];
      for (const [key, color, name] of series) {
        const pts = rows.map((r, k) => [k, r[key]]).filter(([, v]) => v != null);
        svg('path', { d: pts.map(([k, v], i) => `${i ? 'L' : 'M'}${xs(k).toFixed(1)} ${ys(v).toFixed(1)}`).join(''), class: `dp-series op-line-${color}` }, root);
        for (const [k, v] of pts) {
          const r = rows[k];
          const dot = svg('circle', { cx: xs(k), cy: ys(v), r: 4.5, class: `op-dot op-dot-${color}`, tabindex: 0 }, root);
          bindTip(dot, tip, () => {
            const vs = key === 'opt' ? [[r.best, r.bestName ? `vs ${r.bestName}` : null], [r.offload, 'vs PipeOffload']] : [];
            return `<strong>${name} · size ${r.size}</strong>`
              + (key === 'best' ? `<span class="dp-tip__row">${r.bestName}<b>${secs(v)} s</b></span>` : `<span class="dp-tip__row">time per iteration<b>${secs(v)} s</b></span>`)
              + vs.filter(([base]) => base != null).map(([base, label]) => `<span class="dp-tip__row">${label}<b>${v < base ? '−' : '+'}${Math.abs(Math.round((v / base - 1) * 100))}%</b></span>`).join('');
          });
        }
        const [kl, vl] = pts[pts.length - 1];
        ends.push([name, xs(kl), ys(vl), color]);
      }
      // End labels, kept apart.
      ends.sort((a, b) => a[2] - b[2]);
      for (let i = 1; i < ends.length; i++) if (ends[i][2] - ends[i - 1][2] < 14) ends[i][2] = ends[i - 1][2] + 14;
      for (const [name, x, y] of ends) svg('text', { x: x + 10, y: y + 4, class: 'op-endname' }, root).textContent = name;

      // Caption from the numbers.
      const lim = rows.filter((r) => r.best == null);
      const rich = rows.filter((r) => r.best != null);
      const cut = (r) => Math.round((1 - r.opt / r.offload) * 100);
      let text = '';
      if (rich.length) {
        const gap = Math.max(...rich.map((r) => r.opt / r.best - 1));
        text += gap <= 0.05
          ? `While the schedules without offloading fit, OptPipe is within ${Math.max(1, Math.round(gap * 100))}% of the best of them. `
          : `While the schedules without offloading fit, the best of them is up to ${Math.round(gap * 100)}% faster than OptPipe. `;
      }
      if (lim.length) {
        const cuts = lim.map(cut);
        const lo = Math.min(...cuts);
        const hi = Math.max(...cuts);
        text += `From size ${lim[0].size}, only PipeOffload and OptPipe fit, and OptPipe takes <strong>${lo === hi ? `${lo}%` : `${lo}–${hi}%`} less time</strong> per iteration.`;
      }
      caption.innerHTML = text;

      // Table.
      table.textContent = '';
      const hr = el('tr', null, el('thead', null, table));
      ['Size', ...BASELINES, 'PipeOffload', 'OptPipe'].forEach((h) => el('th', { text: h }, hr));
      const tbody = el('tbody', null, table);
      for (const r of rows) {
        const tr = el('tr', null, tbody);
        el('th', { scope: 'row', text: r.size }, tr);
        r.all.forEach((v) => el('td', { text: v == null ? 'OOM' : `${secs(v)} s` }, tr));
      }
    }

    render();
  }

  /* ---------------------------------------------------------------------------
   * Figure 3: the heuristic against the best schedules, in the simplified model (F, B and W take one
   * slot on every GPU, a transfer takes one or two, and every stored tensor has the same size). Time is
   * the longest span on any GPU, from its first operation to its last. Key: "GPUs-micro-batches-transfer
   * slots"; one row per memory room (tensors of 1, 2 or 3 micro-batches): [no offloading, activations
   * only, both kinds, heuristic, heuristic seconds]. The first three are proven optimal with CP-SAT,
   * except negative entries, which are the best schedule found when the solver could not prove it
   * optimal. Produced by scripts/optpipe_solver_bench.py.
   * ------------------------------------------------------------------------- */
  const SOLVE = {"2-8-1":[[40,40,40,40,0.009],[25,25,25,25,0.001],[24,24,24,24,0.01]],"2-8-2":[[40,40,40,40,0.011],[25,25,25,25,0.001],[24,24,24,24,0.01]],"2-16-1":[[80,80,80,80,0.018],[49,49,49,49,0.002],[48,48,48,48,0.021]],"2-16-2":[[80,80,80,80,0.02],[49,49,49,49,0.003],[48,48,48,48,0.02]],"4-8-1":[[72,44,44,44,0.026],[41,29,28,29,0.02],[31,28,25,28,0.023]],"4-8-2":[[72,58,58,60,0.029],[41,35,35,38,0.023],[31,28,28,33,0.024]],"4-16-1":[[144,84,84,84,0.061],[81,53,52,52,0.02],[57,52,48,52,0.071]],"4-16-2":[[144,114,-114,116,0.081],[81,67,-67,70,0.066],[57,53,-53,59,0.07]],"8-8-1":[[136,52,52,52,0.13],[73,37,35,37,0.07],[55,36,31,35,0.07]],"8-8-2":[[136,66,66,68,0.155],[73,43,43,46,0.092],[55,36,36,44,0.071]],"8-16-1":[[272,92,92,92,0.254],[145,61,-59,61,0.153],[102,60,-53,60,0.159]],"8-16-2":[[272,-122,-122,124,0.278],[145,-76,-76,78,0.171],[102,-63,-63,72,0.168]]};
  const SOLVE_SERIES = [
    ['3', 'no offloading', 'Best schedule without offloading'],
    ['2', 'offload activations', 'Best schedule that offloads activations only'],
    ['1', 'offload both kinds', 'Best schedule that offloads activations and W’s inputs'],
    ['h', 'heuristic', 'Heuristic, both kinds of offloading'],
  ];
  const slotText = (v) => (v < 0 ? `≤ ${-v}` : `${v}`);
  const pct = (x) => Math.round(x * 100);

  function solversFigure(figure, body) {
    const tip = tooltip(figure);
    const state = { gpus: 8, micro: 8, xfer: 1 };
    const controls = el('div', { class: 'dp-controls' }, body);
    const setGpus = choice(controls, 'GPUs', [[2, '2'], [4, '4'], [8, '8']], (v) => { state.gpus = v; render(); });
    const setMicro = choice(controls, 'Micro-batches', [[8, '8'], [16, '16']], (v) => { state.micro = v; render(); });
    const setXfer = choice(controls, 'Transfer', [[1, '1 slot'], [2, '2 slots']], (v) => { state.xfer = v; render(); });
    const stage = el('div', { class: 'op-chart' }, body);
    legend(body, SOLVE_SERIES.map(([c, name]) => [c === 'h' ? 'op-sw-heur' : `dp-sw-p${c}`, name]));
    const caption = el('p', { class: 'dp-caption op-caption', 'aria-live': 'polite' }, body);

    // Every case, in a table.
    const data = el('details', { class: 'dp-data' }, body);
    el('summary', { text: 'Show all 36 cases' }, data);
    const table = el('table', null, data);
    const hr = el('tr', null, el('thead', null, table));
    ['GPUs', 'Micro-batches', 'Transfer', 'Room', 'No offloading', 'Activations', 'Both kinds', 'Heuristic'].forEach((h) => el('th', { text: h }, hr));
    const tbody = el('tbody', null, table);
    for (const key of Object.keys(SOLVE)) {
      const [g, m, x] = key.split('-').map(Number);
      SOLVE[key].forEach((row, k) => {
        const tr = el('tr', null, tbody);
        [g, m, `${x} slot${x > 1 ? 's' : ''}`, k + 1].forEach((v) => el('td', { text: v }, tr));
        row.slice(0, 4).forEach((v) => el('td', { text: slotText(v) }, tr));
      });
    }

    const W = 680;
    const M = { l: 84, r: 56, t: 28, b: 34 };
    const BAR = 11;
    const GAP = 3;
    const GROUP = 4 * BAR + 3 * GAP;
    const SEP = 20;
    const H = M.t + 3 * GROUP + 2 * SEP + M.b;

    function render() {
      setGpus(state.gpus);
      setMicro(state.micro);
      setXfer(state.xfer);
      const rows = SOLVE[`${state.gpus}-${state.micro}-${state.xfer}`];
      const work = 3 * state.micro;
      const max = Math.max(...rows.flatMap((r) => r.slice(0, 4).map(Math.abs)));
      const step = [5, 10, 20, 25, 50].find((s) => max / s <= 7);
      const xmax = Math.ceil((max * 1.02) / step) * step;
      const PW = W - M.l - M.r;
      const xs = (v) => M.l + (Math.abs(v) / xmax) * PW;

      stage.textContent = '';
      const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dp-svg', role: 'img',
        'aria-label': `Best schedules and the heuristic on ${state.gpus} GPUs with ${state.micro} micro-batches and ${state.xfer}-slot transfers.` }, stage);
      const axisY = H - M.b;
      for (let v = 0; v <= xmax; v += step) {
        svg('line', { x1: xs(v), x2: xs(v), y1: M.t - 6, y2: axisY, class: 'op-grid' }, root);
        svg('text', { x: xs(v), y: axisY + 16, 'text-anchor': 'middle', class: 'dp-tick' }, root).textContent = v;
      }
      svg('text', { x: M.l + PW, y: H - 2, 'text-anchor': 'end', class: 'dp-tick op-small' }, root).textContent = 'time slots';
      svg('line', { x1: xs(work), x2: xs(work), y1: M.t - 10, y2: axisY, class: 'op-ref' }, root);
      svg('text', { x: xs(work) + 4, y: M.t - 14, class: 'dp-tick op-small' }, root).textContent = `no idle slots: ${work}`;

      rows.forEach((row, k) => {
        const y0 = M.t + k * (GROUP + SEP);
        svg('text', { x: M.l - 12, y: y0 + GROUP / 2 - 2, 'text-anchor': 'end', class: 'op-gpu' }, root).textContent = `room for ${k + 1}`;
        svg('text', { x: M.l - 12, y: y0 + GROUP / 2 + 12, 'text-anchor': 'end', class: 'dp-tick op-small' }, root).textContent = k ? 'micro-batches' : 'micro-batch';
        const best = Math.abs(row[2]);
        SOLVE_SERIES.forEach(([c, , long], i) => {
          const v = row[i];
          const y = y0 + i * (BAR + GAP);
          const bar = svg('rect', { x: M.l, y, width: Math.max(1, xs(v) - M.l), height: BAR, rx: 2,
            class: `op-bar op-bar-${c}`, tabindex: 0 }, root);
          const label = c === 'h' && v > best ? `${v} (+${pct(v / best - 1)}%)` : slotText(v);
          svg('text', { x: xs(v) + 5, y: y + BAR - 2, class: 'op-val' }, root).textContent = label;
          bindTip(bar, tip, () => {
            let rowsHtml = `<span class="dp-tip__row">time<b>${Math.abs(v)} slots</b></span>`;
            if (c === 'h') {
              rowsHtml += `<span class="dp-tip__row">found in<b>${row[4] < 0.01 ? 'under 0.01' : row[4].toFixed(2)} s</b></span>`
                + `<span class="dp-tip__row">vs the best ${row[2] < 0 ? 'known ' : ''}schedule<b>${v === best ? 'equal' : `+${pct(v / best - 1)}%`}</b></span>`;
            }
            const hint = c === 'h' ? '' : v < 0 ? 'The best schedule found; the solver could not prove it optimal.' : 'Proven optimal.';
            return `<strong>Room for ${k + 1} · ${long}</strong>${rowsHtml}${hint ? `<em class="dp-tip__hint">${hint}</em>` : ''}`;
          });
        });
      });

      // Caption from the numbers.
      const actCut = Math.max(...rows.map((r) => 1 - Math.abs(r[1]) / r[0]));
      const wCut = Math.max(...rows.map((r) => 1 - Math.abs(r[2]) / Math.abs(r[1])));
      const same = rows.filter((r) => r[3] === Math.abs(r[2])).length;
      const gap = Math.max(...rows.map((r) => r[3] / Math.abs(r[2]) - 1));
      const slowest = Math.max(...rows.map((r) => r[4]));
      let text;
      if (pct(actCut) === 0) {
        text = 'With two GPUs, offloading does not help here. ';
      } else {
        text = `Offloading activations cuts the best time by up to <strong>${pct(actCut)}%</strong>`;
        text += pct(wCut) > 0
          ? `, and offloading W’s inputs too cuts up to <strong>${pct(wCut)}%</strong> more. `
          : `. Offloading W’s inputs too does not help here${state.xfer === 2 ? ', because transfers are slow' : ''}. `;
      }
      const target = rows.some((r) => r[2] < 0) ? 'best known schedule' : 'best schedule';
      const took = `${slowest < 0.01 ? '0.01' : slowest.toFixed(2)} s`;
      if (same === 3) text += `The heuristic matches the ${target} in all three cases and takes at most ${took}.`;
      else if (same === 0) text += `The heuristic is at most ${pct(gap)}% slower than the ${target} and takes at most ${took}.`;
      else text += `The heuristic matches the ${target} in ${same === 1 ? 'one' : 'two'} of the three cases, is at most ${pct(gap)}% slower in the others, and takes at most ${took}.`;
      caption.innerHTML = text;
    }

    render();
  }

  const FIGURES = {
    schedules: schedulesFigure,
    results: resultsFigure,
    solvers: solversFigure,
  };

  function init() {
    document.querySelectorAll('.op-fig[data-optpipe]').forEach((figure) => {
      const build = FIGURES[figure.dataset.optpipe];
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
