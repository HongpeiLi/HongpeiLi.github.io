"""Generate the line drawings shown on blog cards (assets/post-art/*.svg).

Each drawing is a monochrome technical sketch that uses currentColor, so the page sets
its colour in light and dark mode. Run from the repository root:

    python3 scripts/post_art.py

With --share, it also renders each drawing to content/post/<post>/featured.png (1200 x 630,
light theme) for every post whose front matter sets `card_art`. The theme uses a page's
featured image as its link-preview (og:image) picture. This step needs Google Chrome:

    python3 scripts/post_art.py --share            # every post
    python3 scripts/post_art.py --share optpipe    # only content/post/optpipe

Chrome's anti-aliasing changes between versions, so re-render only the posts whose drawing changed.

The D-PDLP and OSDN drawings also carry a generated CSS animation (see `film`); the share
image is rendered with reduced motion, so it shows the still picture.
"""

import math
import random
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "post-art"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


def f(x):
    return f"{x:.1f}".rstrip("0").rstrip(".")


def svg(view_w, view_h, name, body, label):
    return (
        f'<svg class="post-art post-art--{name}" viewBox="0 0 {view_w} {view_h}" '
        f'role="img" aria-label="{label}" preserveAspectRatio="xMidYMid meet">\n{body}</svg>\n'
    )


# The two zooming drawings (processor_grid, online_preconditioner) are short films in CSS. A <g class="pa-camera">
# holds the scene and is moved by generated keyframes; --cam (registered in custom.css) is its zoom, which
# .pa-pin markers divide out to keep their size. Headlines that narrate each phase sit outside the camera.
# The still picture (no animation, reduced motion, share image) is the whole scene, without the narration.

def camera_view(points, W, VH, pad_x, pad_y, cap):
    """Keyframe declarations that frame the given screen points in the W x VH view, zoomed at most cap."""
    xs, ys = [x for x, _ in points], [y for _, y in points]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    z = min(W / (max(xs) - min(xs) + 2 * pad_x), VH / (max(ys) - min(ys) + 2 * pad_y), cap)
    return f"--cam: {z:.3f}; transform: translate({W / 2 - z * cx:.1f}px, {VH / 2 - z * cy:.1f}px) scale({z:.3f});"


WHOLE_VIEW = "--cam: 1; transform: translate(0px, 0px) scale(1);"


def window_keyframes(name, a, b, e, off="0", on="1", prop="opacity"):
    """prop is `on` from a + e to b - e (in % of the loop), `off` otherwise."""
    return (f"@keyframes {name} {{ 0%, {a:.2f}% {{ {prop}: {off}; }} {a + e:.2f}%, {b - e:.2f}% {{ {prop}: {on}; }} "
            f"{b:.2f}%, 100% {{ {prop}: {off}; }} }}")


def headlines(phases):
    """Headline and subline for each (start %, end %, headline, subline); returns the elements and their windows."""
    hud, windows = [], []
    for n, (a, b, head, sub) in enumerate(phases):
        hud.append(f'<g class="pa-hud pa-h{n}"><text class="pa-head" x="24" y="42">{head}</text>'
                   f'<text class="pa-hud-text" x="24" y="62">{sub}</text></g>')
        windows.append((f"pa-h{n}", a, b))
    return hud, windows


def film(W, VH, scene, hud, uid):
    """The scene inside the camera, clipped above the caption row, then the narration over a band that
    fades the top of the scene into the paper (class pa-band, shown by the drawing's own keyframes)."""
    stop = '<stop offset="{}" style="stop-color: var(--pa-paper); stop-opacity: {}"/>'
    return ([f'<defs><clipPath id="{uid}-view"><rect width="{W}" height="{VH}"/></clipPath>'
             f'<linearGradient id="{uid}-fade" x1="0" y1="0" x2="0" y2="1">'
             + stop.format(0, .94) + stop.format(.6, .8) + stop.format(1, 0) + '</linearGradient></defs>',
             f'<g clip-path="url(#{uid}-view)"><g class="pa-camera">'] + scene + ["</g></g>",
             f'<rect class="pa-hud pa-band" width="{W}" height="96" fill="url(#{uid}-fade)"/>'] + hud)


def processor_grid():
    """D-PDLP, after Figure 2 of the post: A split over a 2 x 4 processor grid on an oblique plane.

    GPU (i, j) holds the block A[i,j] (stems are its nonzeros), the primal block x[j] (green, one
    segment per grid column) and the dual block y[i] (orange, one segment per grid row).
    AllReduce_R sums the partial A^T y results down each grid column and updates x;
    AllReduce_C sums the partial A x results across each grid row and updates y."""
    W, H = 640, 360
    ax, ay, cx, cy, ox, oy = 1.0, 0.16, -0.72, 0.38, 210, 104

    def P(u, v):
        return ox + u * ax + v * cx, oy + u * ay + v * cy

    def pts(points):
        return " ".join(f"{f(x)},{f(y)}" for x, y in (P(u, v) for u, v in points))

    def line(u0, v0, u1, v1, cls):
        x0, y0 = P(u0, v0)
        x1, y1 = P(u1, v1)
        return f'<line class="{cls}" x1="{f(x0)}" y1="{f(y0)}" x2="{f(x1)}" y2="{f(y1)}"/>'

    def dot(u, v, cls):
        x, y = P(u, v)
        return f'<circle class="{cls}" cx="{f(x)}" cy="{f(y)}" r="2.6"/>'

    rows, cols, tw, th, gap = 2, 4, 92, 86, 6
    gw, gh = cols * tw + (cols - 1) * gap, rows * th + (rows - 1) * gap
    U = [c * (tw + gap) for c in range(cols)]
    V = [r * (th + gap) for r in range(rows)]
    rng = random.Random(11)
    plane = f"matrix({ax} {ay} {cx} {cy} {ox} {oy})"
    out = []

    rf, cf = 1, 1                                  # the GPU the camera follows: front row, second column
    gpu = rf * cols + cf + 1
    col_mates = [r * cols + cf + 1 for r in range(rows) if r != rf]
    row_mates = [rf * cols + c + 1 for c in range(cols) if c != cf]

    def tile(r, c):
        u0, v0 = U[c], V[r]
        return [(u0, v0), (u0 + tw, v0), (u0 + tw, v0 + th), (u0, v0 + th)]

    def nums(ids):
        return ", ".join(map(str, ids[:-1])) + " AND " + str(ids[-1]) if len(ids) > 1 else str(ids[0])

    # x[j] along the far edge (one segment per grid column), y[i] along the left edge.
    for c, u0 in enumerate(U):
        f_ = " pa-x-f" if c == cf else ""
        out.append(f'<polygon class="pa-vec pa-x{f_}" points="{pts([(u0, -28), (u0 + tw, -28), (u0 + tw, -18), (u0, -18)])}"/>')
    for r, v0 in enumerate(V):
        f_ = " pa-y-f" if r == rf else ""
        out.append(f'<polygon class="pa-vec pa-y{f_}" points="{pts([(-28, v0), (-18, v0), (-18, v0 + th), (-28, v0 + th)])}"/>')

    # Blocks of A, one per GPU, labelled on the plane.
    labels = []
    for r, v0 in enumerate(V):
        for c, u0 in enumerate(U):
            out.append(f'<polygon class="pa-tile" points="{pts(tile(r, c))}"/>')
            labels.append(f'<text class="pa-gpu" x="{u0 + 6}" y="{v0 + 13}">GPU {r * cols + c + 1}</text>')
    out.append(f'<g transform="{plane}">' + "".join(labels) + "</g>")

    # The followed GPU's two AllReduce groups, and the GPU itself; shown only in the animation.
    out.extend(f'<polygon class="pa-hl pa-hl-r" points="{pts(tile(r, cf))}"/>' for r in range(rows))
    out.extend(f'<polygon class="pa-hl pa-hl-c" points="{pts(tile(rf, c))}"/>' for c in range(cols))
    out.append(f'<polygon class="pa-hl pa-hl-f" points="{pts(tile(rf, cf))}"/>')

    # Nonzeros of each block as stems, far row first.
    for r, v0 in enumerate(V):
        for c, u0 in enumerate(U):
            stems = []
            for _ in range(15):
                u = u0 + 10 + rng.random() * (tw - 18)
                v = v0 + 20 + rng.random() * (th - 26)
                h = 5 + 30 * rng.random() ** 2.2
                x, y = P(u, v)
                stems.append(f'<line x1="{f(x)}" y1="{f(y)}" x2="{f(x)}" y2="{f(y - h)}"/>'
                             f'<circle cx="{f(x)}" cy="{f(y - h)}" r="1.1"/>')
            f_ = " pa-stems-f" if (r, c) == (rf, cf) else ""
            out.append(f'<g class="pa-stems{f_}">' + "".join(stems) + "</g>")

    # AllReduce_R: the two GPUs of each grid column; AllReduce_C: the four GPUs of each grid row.
    for c, u0 in enumerate(U):
        u = u0 + tw * 0.3
        g = "pa-link-group pa-r-f" if c == cf else "pa-link-group"
        out.append(f'<g class="{g}">' + line(u, V[0] + th * 0.55, u, V[1] + th * 0.55, "pa-link pa-link-r")
                   + "".join(dot(u, v0 + th * 0.55, "pa-node pa-node-r pa-pin") for v0 in V) + "</g>")
    for r, v0 in enumerate(V):
        v = v0 + th * 0.8
        g = "pa-link-group pa-c-f" if r == rf else "pa-link-group"
        out.append(f'<g class="{g}">' + line(U[0] + tw * 0.62, v, U[-1] + tw * 0.62, v, "pa-link pa-link-c")
                   + "".join(dot(u0 + tw * 0.62, v, "pa-node pa-node-c pa-pin") for u0 in U) + "</g>")

    # Vector names, in screen space.
    xx, xy = P(-6, -23)
    yx, yy = P(-23, -6)
    out.append(f'<text class="pa-name pa-name-x" x="{f(xx - 4)}" y="{f(xy + 4)}" text-anchor="end">x</text>')
    out.append(f'<text class="pa-name pa-name-y" x="{f(yx - 2)}" y="{f(yy - 6)}" text-anchor="middle">y</text>')

    # The film: one PDHG iteration as in Figure 2 of the post, following one GPU. Close on the GPU for
    # each local SpMV; pulled back to its column for AllReduce_R and the x update, and to its row for
    # AllReduce_C and the y update; then the whole grid, where every GPU does the same.
    VH, T = H - 50, 16
    sel = ".post-art--processor-grid"
    lift = [(x, y - 36) for x, y in (P(u, v) for u, v in tile(rf, cf))]
    close = camera_view([P(u, v) for u, v in tile(rf, cf)] + lift, W, VH, 40, 24, 2.6)
    strip = P(U[cf] + tw / 2, -28)
    column = camera_view([P(u, v) for r in range(rows) for u, v in tile(r, cf)] + [(strip[0], strip[1] - 56)],
                         W, VH, 30, 16, 2.0)
    row = camera_view([P(u, v) for c in range(cols) for u, v in tile(rf, c)] + [P(-40, V[rf]), P(-40, V[rf] + th)],
                      W, VH, 24, 30, 2.0)
    hud, windows = headlines([
        (6, 20, f"GPU {gpu} multiplies its tile", "1 OF 6 · LOCAL Aᵀy, ONE PART OF THE SUM"),
        (24, 33, "Sum down the column", f"2 OF 6 · ALLREDUCE_R WITH GPU {nums(col_mates)}"),
        (33, 41, f"Update x{chr(0x2080 + cf + 1)}", "3 OF 6 · ON EVERY GPU OF THE COLUMN, NO COMMUNICATION"),
        (46, 60, "Multiply by the new x", f"4 OF 6 · LOCAL Ax̄ ON GPU {gpu}"),
        (64, 74, "Sum across the row", f"5 OF 6 · ALLREDUCE_C WITH GPUS {nums(row_mates)}"),
        (74, 82, f"Update y{chr(0x2080 + rf + 1)}", "6 OF 6 · THEN THE NEXT ITERATION STARTS"),
        (87, 99, "Every GPU does the same", "TWO ALLREDUCES PER ITERATION, NO OTHER COMMUNICATION"),
    ])
    windows += [("pa-hl-r", 23, 42), ("pa-hl-c", 63, 83)]
    css = [f"{sel} :is(.pa-hud, .pa-hl) {{ opacity: 0; }}",
           "@media (prefers-reduced-motion: no-preference) {",
           f"  {sel} .pa-camera {{ transform-origin: 0 0; animation: pa-dp-cam {T}s cubic-bezier(.45, 0, .35, 1) infinite; }}",
           f"  {sel} .pa-pin {{ transform-box: fill-box; transform-origin: center; transform: scale(calc(1 / var(--cam))); }}",
           f"  {sel} .pa-link {{ animation: pa-dp-flow 1.4s linear infinite; }}",
           f"  {sel} .pa-link-group {{ animation: pa-dp-links {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-r-f {{ animation: pa-dp-r-f {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-c-f {{ animation: pa-dp-c-f {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-stems-f {{ animation: pa-dp-spmv {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-x-f {{ animation: pa-dp-x {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-y-f {{ animation: pa-dp-y {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-hl-f {{ animation: pa-dp-hl-f {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-hl-r {{ animation: pa-dp-hl-r {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-hl-c {{ animation: pa-dp-hl-c {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-name {{ animation: pa-dp-names {T}s ease-in-out infinite; }}",
           f"  {sel} .pa-band {{ animation: pa-dp-band {T}s linear infinite; }}",
           ]
    css += [f"  {sel} .{c} {{ animation: pa-dp-{c[3:]} {T}s linear infinite; }}" for c, _, _ in windows if not c.startswith("pa-hl")]
    css.append("}")
    css.append(f"@keyframes pa-dp-cam {{ 0% {{ {WHOLE_VIEW} }} 6%, 18% {{ {close} }} 25%, 40% {{ {column} }} "
               f"46%, 58% {{ {close} }} 65%, 81% {{ {row} }} 87%, 100% {{ {WHOLE_VIEW} }} }}")
    css.append("@keyframes pa-dp-flow { to { stroke-dashoffset: -14; } }")
    css.append("@keyframes pa-dp-names { 0%, 2%, 87%, 100% { opacity: 1; } 5%, 84% { opacity: 0; } }")
    css.append("@keyframes pa-dp-band { 0%, 4% { opacity: 0; } 6%, 98% { opacity: 1; } 99.5%, 100% { opacity: 0; } }")
    # Every link is dim while the camera follows one GPU; its own group lights up when it communicates.
    css.append("@keyframes pa-dp-links { 0%, 2%, 86%, 100% { opacity: 1; } 5%, 83% { opacity: .12; } }")
    css.append("@keyframes pa-dp-r-f { 0%, 2%, 86%, 100% { opacity: 1; } 5%, 24% { opacity: .12; } 27%, 33% { opacity: 1; } "
               "36%, 83% { opacity: .12; } }")
    css.append("@keyframes pa-dp-c-f { 0%, 2%, 86%, 100% { opacity: 1; } 5%, 64% { opacity: .12; } 67%, 74% { opacity: 1; } "
               "77%, 83% { opacity: .12; } }")
    css.append("@keyframes pa-dp-spmv { 0%, 7%, 18%, 47%, 58%, 100% { opacity: 1; } 9.5%, 14%, 49.5%, 54% { opacity: .25; } "
               "12%, 16%, 52%, 56% { opacity: 1; } }")
    css.append("@keyframes pa-dp-x { 0%, 34%, 41%, 100% { fill-opacity: .16; } 36%, 39% { fill-opacity: .7; } }")
    css.append("@keyframes pa-dp-y { 0%, 75%, 82%, 100% { fill-opacity: .16; } 77%, 80% { fill-opacity: .7; } }")
    for c, a_, b_ in windows:
        css.append(window_keyframes("pa-dp-" + c[3:], a_, b_, 1.5 if c.startswith("pa-hl") else 0.8))
    css.append(f"@keyframes pa-dp-hl-f {{ 0%, 4% {{ opacity: 0; }} 6%, 20% {{ opacity: 1; }} 22%, 44% {{ opacity: 0; }} "
               f"46%, 60% {{ opacity: 1; }} 62%, 100% {{ opacity: 0; }} }}")

    # Legend, fixed below the film.
    base = H - 34
    sub = '<tspan dy="3" font-size="8">{}</tspan>'
    legend = [f'<text class="pa-label pa-label-strong" x="24" y="{base}">A · 2 × 4 PROCESSOR GRID</text>',
              f'<line class="pa-link pa-link-r" x1="{W - 330}" y1="{base - 4}" x2="{W - 306}" y2="{base - 4}"/>',
              f'<text class="pa-label" x="{W - 298}" y="{base}">ALLREDUCE{sub.format("R")}<tspan dy="-3"> → x</tspan></text>',
              f'<line class="pa-link pa-link-c" x1="{W - 168}" y1="{base - 4}" x2="{W - 144}" y2="{base - 4}"/>',
              f'<text class="pa-label" x="{W - 136}" y="{base}">ALLREDUCE{sub.format("C")}<tspan dy="-3"> → y</tspan></text>']
    body = ["<style>\n" + "\n".join(css) + "\n</style>"] + film(W, VH, out, hud, "pa-dp") + legend
    return svg(W, H, "processor-grid", "\n".join(body) + "\n",
               "A matrix split over a two-by-four grid of GPUs; each GPU holds a block of A, a block of x and a block of y. "
               "AllReduce sums partial results down each grid column to update x and across each grid row to update y")


def solve_time():
    """PDNLP: solve time against problem size, Mosek vs rAPDHG + L-BFGS-B (post's table)."""
    W, H = 640, 360
    sizes = [8e4, 8e5, 8e6, 1e7, 2e7]
    mosek = [1.60, 29.13, 218.56, 302.05, 556.57]
    ours = [1.33, 2.75, 9.48, 20.98, 87.61]
    left, right, top, bottom = 104, 584, 66, 284
    lx0, lx1 = math.log10(4e4), math.log10(4e7)
    ly0, ly1 = math.log10(0.8), math.log10(1000)

    def X(v):
        return left + (math.log10(v) - lx0) / (lx1 - lx0) * (right - left)

    def Y(v):
        return bottom - (math.log10(v) - ly0) / (ly1 - ly0) * (bottom - top)

    out = [f'<path class="pa-axis" d="M{left} {top - 6}V{bottom}H{right + 6}"/>']
    for t, lab in [(1, "1"), (10, "10"), (100, "100"), (1000, "1000")]:
        y = Y(t)
        out.append(f'<line class="pa-grid" x1="{left}" y1="{f(y)}" x2="{right}" y2="{f(y)}"/>')
        out.append(f'<text class="pa-tick" x="{left - 10}" y="{f(y + 4)}" text-anchor="end">{lab}</text>')
    for t, lab in [(1e5, "10⁵"), (1e6, "10⁶"), (1e7, "10⁷")]:
        x = X(t)
        out.append(f'<line class="pa-axis" x1="{f(x)}" y1="{bottom}" x2="{f(x)}" y2="{bottom + 5}"/>')
        out.append(f'<text class="pa-tick" x="{f(x)}" y="{bottom + 21}" text-anchor="middle">{lab}</text>')

    def path(vals, cls):
        d = " ".join(("M" if i == 0 else "L") + f"{f(X(s))} {f(Y(v))}" for i, (s, v) in enumerate(zip(sizes, vals)))
        return f'<path class="{cls}" d="{d}"/>'

    out.append(path(mosek, "pa-series pa-mosek"))
    out.append(path(ours, "pa-series pa-ours"))
    for s, v in zip(sizes, mosek):
        out.append(f'<circle class="pa-dot-open" cx="{f(X(s))}" cy="{f(Y(v))}" r="3.5"/>')
    for s, v in zip(sizes, ours):
        out.append(f'<circle class="pa-dot" cx="{f(X(s))}" cy="{f(Y(v))}" r="3.5"/>')
    # Speed-up bracket at 8M variables (23.1x).
    bx = X(8e6)
    out.append(f'<path class="pa-bracket" d="M{f(bx - 16)} {f(Y(218.56))}H{f(bx - 22)}V{f(Y(9.48))}H{f(bx - 16)}"/>')
    out.append(f'<text class="pa-label pa-label-strong" x="{f(bx - 32)}" y="{f((Y(218.56) + Y(9.48)) / 2 + 4)}" text-anchor="end">23×</text>')
    out.append(f'<text class="pa-label" x="{f(X(8e5) - 6)}" y="{f(Y(29.13) - 14)}" text-anchor="end">MOSEK</text>')
    out.append(f'<text class="pa-label pa-label-accent" x="{f(X(8e5) + 4)}" y="{f(Y(2.75) + 24)}">GPU · rAPDHG + L-BFGS-B</text>')
    out.append(f'<text class="pa-label" x="{left}" y="{top - 18}">SOLVE TIME (S)</text>')
    out.append(f'<text class="pa-label" x="{right}" y="{H - 26}" text-anchor="end">VARIABLES</text>')
    return svg(W, H, "solve-time", "\n".join(out) + "\n",
               "Solve time against number of variables: the GPU solver is up to 23 times faster than Mosek")


def online_steps(kappa=10.0, start=(-2.0, 0.55), steps=12):
    """Gradient steps on f(x) = (x_r^2 / kappa + x_f^2) / 2, the memory loss in a rare-key direction
    (curvature 1/kappa) and a frequent-key direction (curvature 1).

    Returns the iterates of the best fixed step 2 / (1 + 1/kappa) and of the online diagonal step d,
    which starts at the same value and follows the hypergradient of h(d) = [f(x - d * g) - f(x)] / |g|^2
    with learning rate 1, the loss function, the curvatures, and the step sizes d used for each online
    iterate. Figure 1 of the post (runSteps in assets/js/osdn-figures.js) runs the same computation
    with the same start."""
    lam = (1.0 / kappa, 1.0)
    alpha = 2.0 / (lam[0] + lam[1])

    def loss(x):
        return 0.5 * sum(l * v * v for l, v in zip(lam, x))

    fixed, x = [tuple(start)], list(start)
    for _ in range(steps):
        x = [v - alpha * l * v for v, l in zip(x, lam)]
        fixed.append(tuple(x))
    online, x, d = [tuple(start)], list(start), [alpha, alpha]
    used = [tuple(d)]                   # used[k]: the step sizes that produced iterate k (used[0]: the initial d)
    for _ in range(steps):
        g = [l * v for l, v in zip(lam, x)]
        norm = sum(gi * gi for gi in g)
        used.append(tuple(d))
        if norm < 1e-300:
            online.append(tuple(x))
            continue
        x, d = ([v - di * gi for v, di, gi in zip(x, d, g)],
                [di - gi * gi * (l * di - 1.0) / norm for di, gi, l in zip(d, g, lam)])
        online.append(tuple(x))
    return fixed, online, loss, lam, used


def online_preconditioner():
    """OSDN, after Figure 1 of the post, in three dimensions: the memory loss
    f = (x_r^2 / kappa + x_f^2) / 2 as a wireframe bowl over the plane of a rare-key and a frequent-key
    direction, ten times flatter along the rare one. The best fixed step zigzags down the steep walls;
    the online diagonal step drops onto the rare-key axis and slides to the minimum. Every iterate sits
    on the surface, with a stem down to the floor, where the two paths are drawn as in Figure 1."""
    W, H = 640, 360
    fixed, online, loss, lam, used = online_steps()
    kappa = 1 / lam[0]
    top = loss(fixed[0]) * 1.12                    # the rim of the bowl
    R = math.sqrt(2 * top * kappa)                 # rim half-width along the rare-key direction
    ox, oy = 322, 258                              # the minimum, on the floor
    ax, ay = 80, 8                                 # screen offset per unit along the rare-key direction
    bx, by = 46, -26                               # ... per unit along the frequent-key direction (depth)
    hz = 380                                       # pixels per unit of loss

    def P(xr, xf, z=0.0):
        return ox + xr * ax + xf * bx, oy + xr * ay + xf * by - z * hz

    def pts(seq):
        return " ".join(f"{f(x)},{f(y)}" for x, y in seq)

    def poly(seq, cls, extra=""):
        return f'<polyline class="{cls}"{extra} points="{pts(seq)}"/>'

    out = []

    # Floor: a plate with a fine grid, the two key axes, and the rim's footprint.
    X0, X1, Y0, Y1 = -3.0, 3.0, -1.0, 1.0
    out.append(f'<polygon class="pa-floor" points="{pts([P(X0, Y0), P(X1, Y0), P(X1, Y1), P(X0, Y1)])}"/>')
    for i in range(1, 30):
        x = X0 + (X1 - X0) * i / 30
        out.append(f'<line class="pa-grid" x1="{f(P(x, Y0)[0])}" y1="{f(P(x, Y0)[1])}" x2="{f(P(x, Y1)[0])}" y2="{f(P(x, Y1)[1])}"/>')
    for j in range(1, 8):
        y = Y0 + (Y1 - Y0) * j / 8
        out.append(f'<line class="pa-grid" x1="{f(P(X0, y)[0])}" y1="{f(P(X0, y)[1])}" x2="{f(P(X1, y)[0])}" y2="{f(P(X1, y)[1])}"/>')
    out.append(f'<path class="pa-keyaxis" d="M{f(P(X0, 0)[0])} {f(P(X0, 0)[1])}L{f(P(X1, 0)[0])} {f(P(X1, 0)[1])}'
               f'M{f(P(0, Y0)[0])} {f(P(0, Y0)[1])}L{f(P(0, Y1)[0])} {f(P(0, Y1)[1])}"/>')
    ring = [P(R * math.cos(t), R / math.sqrt(kappa) * math.sin(t)) for t in (2 * math.pi * i / 120 for i in range(121))]
    out.append(poly(ring, "pa-shadow"))

    # Shadows of the two paths on the floor, as in Figure 1.
    out.append(poly([P(*p) for p in fixed], "pa-series pa-fixed pa-faint"))
    out.append(poly([P(*p) for p in online], "pa-series pa-online pa-faint"))

    # The rare-key slice: the plane x_f = 0, where the online step learns its larger step, and the
    # bowl's cross-section in it.
    zs = top * 1.12
    out.append(f'<polygon class="pa-slice" points="{pts([P(-R, 0), P(R, 0), P(R, 0, zs), P(-R, 0, zs)])}"/>')
    section = [P(x, 0, x * x / (2 * kappa)) for x in (R * (2 * i / 80 - 1) for i in range(81))]

    # The bowl: level rings, evenly spaced in radius, and meridians from the rim to the minimum.
    n_ring, n_mer = 22, 64
    for k in range(1, n_ring + 1):
        c = top * (k / n_ring) ** 2
        rr, rf = math.sqrt(2 * c * kappa), math.sqrt(2 * c)
        seq = [P(rr * math.cos(t), rf * math.sin(t), c) for t in (2 * math.pi * i / 120 for i in range(121))]
        out.append(poly(seq, "pa-ring pa-ring-rim" if k == n_ring else "pa-ring"))
    for m in range(n_mer):
        t = 2 * math.pi * m / n_mer
        seq = [P(R * r * math.cos(t), R / math.sqrt(kappa) * r * math.sin(t), top * r * r) for r in (i / 24 for i in range(25))]
        out.append(poly(seq, "pa-meridian"))
    out.append(poly(section, "pa-section"))

    # The two paths, one piece per step so the animation can lay them down step by step: shadows on
    # the floor, stems from the surface, and the paths on the surface.
    def S(p):
        return P(p[0], p[1], loss(p))

    def seg(a, b, cls, k):
        return f'<line class="{cls} pa-k{k}" x1="{f(a[0])}" y1="{f(a[1])}" x2="{f(b[0])}" y2="{f(b[1])}"/>'

    def cut(points):
        for i, p in enumerate(points):
            if i and math.hypot(*(a - b for a, b in zip(P(*p), P(0, 0)))) < 7:
                return i
        return len(points)

    n_on = cut(online)                             # online iterates closer than this to the minimum get no marker
    steps = len(fixed) - 1
    for k in range(1, steps + 1):
        out.append(seg(P(*fixed[k - 1]), P(*fixed[k]), "pa-series pa-fixed pa-faint", k))
        out.append(seg(P(*online[k - 1]), P(*online[k]), "pa-series pa-online pa-faint", k))
    for k, p in enumerate(fixed):
        out.append(seg(S(p), P(*p), "pa-drop", k))
    for k in range(1, n_on):
        out.append(seg(S(online[k]), P(*online[k]), "pa-drop", k))
    for k in range(1, steps + 1):
        out.append(seg(S(fixed[k - 1]), S(fixed[k]), "pa-series pa-fixed", k))
        out.append(seg(S(online[k - 1]), S(online[k]), "pa-series pa-online", k))
    for k, p in enumerate(fixed):
        x, y = S(p)
        out.append(f'<circle class="pa-dot-open pa-pin pa-pop pa-k{k}" cx="{f(x)}" cy="{f(y)}" r="2.9"/>')
    for k in range(1, n_on):
        x, y = S(online[k])
        out.append(f'<circle class="pa-dot pa-pin pa-pop pa-k{k}" cx="{f(x)}" cy="{f(y)}" r="2.9"/>')
    mx, my = P(0, 0)
    star = []
    for j in range(10):
        r = 6.5 if j % 2 == 0 else 2.8
        a = math.pi / 2 + j * math.pi / 5
        star.append(f"{f(mx + r * math.cos(a))},{f(my - r * math.sin(a))}")
    out.append(f'<polygon class="pa-star pa-pin" points="{" ".join(star)}"/>')

    # Labels with leader lines. All but START appear once the camera has pulled back.
    def callout(anchor, dx, dy, text, cls="pa-label", end="start", when="pa-late"):
        x, y = anchor
        tx, ty = x + dx, y + dy
        out.append(f'<path class="pa-leader {when}" d="M{f(x)} {f(y)}L{f(tx)} {f(ty)}"/>')
        off = 4 if end == "start" else -4
        out.append(f'<text class="{cls} {when}" x="{f(tx + off)}" y="{f(ty + 4)}" text-anchor="{end}">{text}</text>')

    callout(S(fixed[0]), 0, -30, "START", end="middle", when="pa-start")
    callout(S(fixed[2]), 52, -30, "FIXED STEP β")
    callout(S(online[4]), 52, -34, "ONLINE STEP d", "pa-label pa-label-accent")
    tx, ty = P(R * 0.86, 0, zs)
    out.append(f'<path class="pa-leader pa-late" d="M{f(tx)} {f(ty)}V{f(ty - 50)}"/>')
    out.append(f'<text class="pa-label pa-label-accent pa-late" x="{f(tx + 4)}" y="{f(ty - 54)}" text-anchor="end">RARE-KEY SLICE · d LEARNS A LONGER STEP</text>')
    lx_, ly_ = P(-R, 0, zs)
    out.append(f'<text class="pa-label pa-late" x="{f(lx_)}" y="{f(ly_ - 8)}" text-anchor="middle">LOSS</text>')

    # Axis names run along the edges of the floor.
    def along(px, py, angle, text):
        out.append(f'<text class="pa-label pa-floor-label pa-late" transform="translate({f(px)} {f(py)}) rotate({angle:.1f})">{text}</text>')

    fx_, fy_ = P(0.45, Y0)
    along(fx_, fy_ + 14, math.degrees(math.atan2(ay, ax)), "RARE-KEY DIRECTION →")
    gx_, gy_ = P(X0, Y0 + 0.12)
    along(gx_ - 7, gy_ - 3, math.degrees(math.atan2(by, bx)), "FREQUENT-KEY DIRECTION →")

    # The camera, as in a video: it opens close on the start, follows both paths down, holds on the
    # bottom of the bowl while the fixed step is still zigzagging, then pulls back to the whole bowl.
    # The scene is clipped above the caption row. Markers and the star keep their size while zoomed.
    VH = H - 44
    T = 15

    def view(points, pad_x, pad_y, cap):
        xs, ys = [x for x, _ in points], [y for _, y in points]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        z = min(W / (max(xs) - min(xs) + 2 * pad_x), VH / (max(ys) - min(ys) + 2 * pad_y), cap)
        return f"--cam: {z:.3f}; transform: translate({W / 2 - z * cx:.1f}px, {VH / 2 - z * cy:.1f}px) scale({z:.3f});"

    sx, sy = S(fixed[0])
    close = view([(sx, sy - 44), S(fixed[1])], 40, 36, 2.4)      # the start, its label, and the first step
    early = view([S(p) for p in fixed[:4] + online[:4]], 40, 30, 3.0)
    bottom = view([S(p) for p in fixed[5:] + online[3:n_on]] + [P(0, 0)], 30, 30, 3.4)
    whole = "--cam: 1; transform: translate(0px, 0px) scale(1);"
    show = [2.0] + [8.0 + 3.4 * (k - 1) for k in range(1, steps + 1)]      # % of the loop at which step k appears

    sel = ".post-art--online-preconditioner"
    # --cam is registered (@property) in custom.css: an inline SVG's <style> may not contain "<".
    css = ["@media (prefers-reduced-motion: no-preference) {",
           f"  {sel} .pa-camera {{ transform-origin: 0 0; animation: pa-osdn-cam {T}s cubic-bezier(.45, 0, .35, 1) infinite; }}",
           f"  {sel} .pa-pin {{ transform-box: fill-box; transform-origin: center; transform: scale(calc(1 / var(--cam))); }}",
           f"  {sel} .pa-late {{ animation: pa-osdn-late {T}s linear infinite; }}",
           f"  {sel} .pa-start {{ animation: pa-osdn-start {T}s linear infinite; }}"]
    for k in range(steps + 1):
        css.append(f"  {sel} .pa-k{k} {{ animation: pa-osdn-k{k} {T}s linear infinite; }}")
        css.append(f"  {sel} .pa-pop.pa-k{k} {{ animation: pa-osdn-k{k} {T}s linear infinite, pa-osdn-p{k} {T}s ease-out infinite; }}")
    css.append("}")
    css.append(f"@keyframes pa-osdn-cam {{ 0%, 6% {{ {close} }} 22% {{ {early} }} 40%, 54% {{ {bottom} }} "
               f"68%, 90% {{ {whole} }} 100% {{ {close} }} }}")
    css.append("@keyframes pa-osdn-start { 0%, 1.5% { opacity: 0; } 2.5%, 7% { opacity: 1; } 9%, 67% { opacity: 0; } "
               "73%, 90% { opacity: 1; } 93%, 100% { opacity: 0; } }")
    css.append("@keyframes pa-osdn-late { 0%, 67% { opacity: 0; } 73%, 90% { opacity: 1; } 93%, 100% { opacity: 0; } }")
    for k, t in enumerate(show):
        css.append(f"@keyframes pa-osdn-k{k} {{ 0%, {t:.1f}% {{ opacity: 0; }} {t + 1.2:.1f}%, 92% {{ opacity: 1; }} 96%, 100% {{ opacity: 0; }} }}")
        css.append(f"@keyframes pa-osdn-p{k} {{ 0%, {t:.1f}% {{ scale: 2.2; }} {t + 3:.1f}%, 100% {{ scale: 1; }} }}")
    # The narration, which stays put while the camera moves: a headline for each phase, and a readout
    # of the current step: the loss left, and the step each method takes along each key, against
    # Newton's step 1 / curvature. Hidden in the still picture, where the labels above take over.
    def pct(v):
        v *= 100
        return f"{v:.0f}%" if v >= 9.95 else f"{v:.1f}%" if v >= 0.995 else f"{v:.2f}%" if v >= 0.01 else "<0.01%"

    f0 = loss(fixed[0])
    hud = []
    phases = [(1, show[1], "A rare key and a frequent key", f"THE LOSS IS {kappa:.0f}× FLATTER ALONG THE RARE ONE"),
              (show[1], show[5], "One step size for both", "FIXED β OVERSHOOTS THE STEEP KEY AND ZIGZAGS"),
              (show[5], show[11], "A step size per key", "d SHRINKS ON THE STEEP KEY, GROWS ON THE FLAT ONE"),
              (show[11], 57, "Online reaches the minimum first",
               f"AFTER {steps} STEPS: FIXED {pct(loss(fixed[-1]) / f0)} LEFT, ONLINE {pct(loss(online[-1]) / f0)}")]
    windows = []                                   # (class, start %, end %)
    for n, (a, b, head, sub) in enumerate(phases):
        hud.append(f'<g class="pa-hud pa-h{n}"><text class="pa-head" x="24" y="42">{head}</text>'
                   f'<text class="pa-hud-text" x="24" y="62">{sub}</text></g>')
        windows.append((f"pa-h{n}", a, b))
    cl, c1, c2, c3 = 380, 520, 568, 616            # readout: label column, then right edges of three columns
    hud.append(f'<g class="pa-hud pa-hud-frame">'
               f'<text class="pa-hud-text pa-hud-strong" x="{c1}" y="36" text-anchor="end">FIXED</text>'
               f'<text class="pa-hud-text pa-hud-accent" x="{c2}" y="36" text-anchor="end">ONLINE</text>'
               f'<text class="pa-hud-text pa-hud-faint" x="{c3}" y="36" text-anchor="end">NEWTON</text>'
               f'<text class="pa-hud-text" x="{cl}" y="54">LOSS LEFT</text>'
               f'<text class="pa-hud-text" x="{cl}" y="70">STEP · RARE</text>'
               f'<text class="pa-hud-text" x="{cl}" y="86">STEP · FREQUENT</text>'
               f'<text class="pa-hud-text pa-hud-faint" x="{c3}" y="70" text-anchor="end">{1 / lam[0]:.0f}</text>'
               f'<text class="pa-hud-text pa-hud-faint" x="{c3}" y="86" text-anchor="end">{1 / lam[1]:.0f}</text></g>')
    alpha = 2 / (lam[0] + lam[1])
    for k in range(steps + 1):
        d = used[k]
        hud.append(f'<g class="pa-hud pa-r{k}">'
                   f'<text class="pa-hud-text pa-hud-strong" x="{cl}" y="36">STEP {k} OF {steps}</text>'
                   f'<text class="pa-hud-text pa-hud-strong" x="{c1}" y="54" text-anchor="end">{pct(loss(fixed[k]) / f0)}</text>'
                   f'<text class="pa-hud-text pa-hud-accent" x="{c2}" y="54" text-anchor="end">{pct(loss(online[k]) / f0)}</text>'
                   f'<text class="pa-hud-text pa-hud-strong" x="{c1}" y="70" text-anchor="end">{alpha:.2f}</text>'
                   f'<text class="pa-hud-text pa-hud-accent" x="{c2}" y="70" text-anchor="end">{d[0]:.2f}</text>'
                   f'<text class="pa-hud-text pa-hud-strong" x="{c1}" y="86" text-anchor="end">{alpha:.2f}</text>'
                   f'<text class="pa-hud-text pa-hud-accent" x="{c2}" y="86" text-anchor="end">{d[1]:.2f}</text></g>')
        windows.append((f"pa-r{k}", show[k], show[k + 1] if k < steps else 57))

    css.insert(0, f"{sel} .pa-hud {{ opacity: 0; }}")
    i = css.index("}")                             # the end of the media block
    css[i:i] = ([f"  {sel} :is(.pa-hud-frame, .pa-band) {{ animation: pa-osdn-hud {T}s linear infinite; }}"]
                + [f"  {sel} .{c} {{ animation: pa-osdn-{c[3:]} {T}s linear infinite; }}" for c, _, _ in windows])
    css.append("@keyframes pa-osdn-hud { 0%, 1% { opacity: 0; } 2%, 56% { opacity: 1; } 59%, 100% { opacity: 0; } }")
    for c, a, b in windows:
        e = 0.8 if c.startswith("pa-h") else 0.15
        css.append(f"@keyframes pa-osdn-{c[3:]} {{ 0%, {a:.2f}% {{ opacity: 0; }} {a + e:.2f}%, {b - e:.2f}% {{ opacity: 1; }} "
                   f"{b:.2f}%, 100% {{ opacity: 0; }} }}")

    out = [f"<style>\n" + "\n".join(css) + "\n</style>"] + film(W, VH, out, hud, "pa-osdn")

    # Caption and legend, as in the other drawings.
    base = H - 22
    out.append(f'<text class="pa-label pa-label-strong" x="24" y="{base}">ONLINE SCALED DELTANET</text>')
    lx = W - 360
    out.append(f'<line class="pa-series pa-fixed" x1="{lx}" y1="{base - 4}" x2="{lx + 26}" y2="{base - 4}"/>'
               f'<circle class="pa-dot-open" cx="{lx + 13}" cy="{base - 4}" r="3"/>')
    out.append(f'<text class="pa-label" x="{lx + 34}" y="{base}">FIXED STEP</text>')
    lx += 140
    out.append(f'<line class="pa-series pa-online" x1="{lx}" y1="{base - 4}" x2="{lx + 26}" y2="{base - 4}"/>'
               f'<circle class="pa-dot" cx="{lx + 13}" cy="{base - 4}" r="3"/>')
    out.append(f'<text class="pa-label pa-label-accent" x="{lx + 34}" y="{base}">ONLINE DIAGONAL STEP</text>')
    return svg(W, H, "online-preconditioner", "\n".join(out) + "\n",
               "The memory loss drawn as a wireframe bowl over a rare-key and a frequent-key direction, ten times flatter "
               "along the rare one. The best fixed step zigzags down the steep walls and is still short of the minimum "
               "after twelve steps; the online diagonal step drops onto the rare-key slice and slides to the minimum. "
               "Stems drop each step to the floor, where both paths are traced")


def optpipe_toy():
    """The toy schedules of Figure 1 of the OptPipe post, read from the figure's script (the TOY object in
    assets/js/optpipe-figures.js, made by scripts/optpipe_toy.py), so the drawing always matches it."""
    import json
    js = (ROOT / "assets" / "js" / "optpipe-figures.js").read_text(encoding="utf-8")
    return json.loads(re.search(r"const TOY = (\{.*?\});\n", js).group(1))


def pipeline_schedule():
    """OptPipe, after Figure 1 of the post: the same pipeline (4 GPUs, 8 micro-batches, room for 3
    activations per GPU) under three schedules, each the best of its kind, on one time axis: offload
    every activation, offload none, and choose what to offload (OptPipe). Each schedule has a lane per
    GPU with its F, B and W operations, its offload and reload transfers in a strip below, and its idle
    slots hatched. The film runs all three at once: OptPipe finishes first, at 28 slots."""
    W, H = 640, 360
    gpus, xfer, axis = 4, 2, 40
    toy = optpipe_toy()["3"]
    plans = [("all", "OFFLOAD EVERYTHING"), ("none", "NO OFFLOADING"), ("opt", "OPTPIPE")]

    def parse(entry):
        ops = []
        for s_, row in enumerate(entry["rows"]):
            seq, times = row.split("|")
            for (c, j), t in zip(re.findall(r"([FBW])(\d+)", seq), map(int, times.split(","))):
                ops.append((s_, c, int(j), t))
        return ops, [tuple(x) for x in entry["tr"]]

    x0, sw = 166, 9.6                              # start of the time axis, pixels per slot
    tile_h, strip_h, lane_gap = 7.0, 2.4, 2.6
    pitch = tile_h + strip_h + lane_gap + 1
    row_y = [102, 174, 246]
    X = lambda t: x0 + t * sw
    cls = {"F": "pa-op-f", "B": "pa-op-b", "W": "pa-op-w"}
    out = ['<defs><pattern id="pa-ps-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
           '<line class="pa-hatch" x1="0" y1="0" x2="0" y2="4"/></pattern></defs>']
    summary = {}

    for (key, name), y0 in zip(plans, row_y):
        ops, tr = parse(toy[key])
        span = max(t for *_, t in ops) + 1
        busy = {(s_, t) for s_, _, _, t in ops}
        idle = gpus * span - len(ops)
        summary[key] = (span, round(100 * idle / (gpus * span)), len(tr))
        for s_ in range(gpus):
            y = y0 + s_ * pitch
            out.append(f'<rect class="pa-glane" x="{f(X(0))}" y="{f(y)}" width="{f(axis * sw)}" height="{tile_h}"/>')
            for t in range(span):
                if (s_, t) not in busy:
                    out.append(f'<rect class="pa-idle pa-s{t}" x="{f(X(t) + 0.6)}" y="{f(y)}" width="{f(sw - 1.2)}" height="{tile_h}" '
                               f'fill="url(#pa-ps-hatch)"/>')
        for s_, c, j, t in ops:
            y = y0 + s_ * pitch
            out.append(f'<rect class="{cls[c]} pa-s{t}" x="{f(X(t) + 0.6)}" y="{f(y)}" width="{f(sw - 1.2)}" height="{tile_h}" rx="1"/>')
        for s_, j, o, r in tr:
            y = y0 + s_ * pitch + tile_h + 0.8
            for t0 in (o, r):
                out.append(f'<rect class="pa-xfer pa-s{t0}" x="{f(X(t0) + 0.6)}" y="{f(y)}" width="{f(xfer * sw - 1.2)}" height="{strip_h}"/>')
        # Name, idle share, and where the schedule ends.
        mid = y0 + (gpus * pitch) / 2
        accent = " pa-label-accent" if key == "opt" else ""
        out.append(f'<text class="pa-label pa-label-strong{accent}" x="{x0 - 14}" y="{f(mid - 1)}" text-anchor="end">{name}</text>')
        out.append(f'<text class="pa-label pa-rowsub" x="{x0 - 14}" y="{f(mid + 12)}" text-anchor="end">IDLE {summary[key][1]}%</text>')
        top, bottom = y0 - 5, y0 + gpus * pitch - lane_gap + 3
        out.append(f'<line class="pa-finish{accent and " pa-finish-accent"} pa-s{span - 1}" x1="{f(X(span))}" y1="{f(top)}" x2="{f(X(span))}" y2="{f(bottom)}"/>')
        out.append(f'<text class="pa-label pa-label-strong{accent} pa-s{span - 1}" x="{f(X(span) + 6)}" y="{f(mid + 4)}">{span} SLOTS</text>')

    # The best possible with unlimited memory, and a time axis.
    ref_top, ref_bottom = row_y[0] - 14, row_y[-1] + gpus * pitch + 2
    out.append(f'<line class="pa-keyaxis" x1="{f(X(27))}" y1="{f(ref_top)}" x2="{f(X(27))}" y2="{f(ref_bottom)}"/>')
    out.append(f'<text class="pa-label pa-rowsub" x="{f(X(27) - 5)}" y="{f(ref_top + 3)}" text-anchor="end">UNLIMITED MEMORY · 27</text>')
    ay = ref_bottom + 6
    out.append(f'<line class="pa-axis" x1="{f(X(0))}" y1="{f(ay)}" x2="{f(X(axis))}" y2="{f(ay)}"/>')
    for t in range(0, axis + 1, 10):
        out.append(f'<line class="pa-axis" x1="{f(X(t))}" y1="{f(ay)}" x2="{f(X(t))}" y2="{f(ay + 3)}"/>'
                   f'<text class="pa-tick" x="{f(X(t))}" y="{f(ay + 14)}" text-anchor="middle">{t}</text>')
    out.append(f'<text class="pa-tick" x="{f(X(axis) + 16)}" y="{f(ay + 14)}">SLOTS</text>')

    # The playhead, across all three schedules.
    out.append(f'<line class="pa-playhead" x1="{f(X(0))}" y1="{f(ref_top)}" x2="{f(X(0))}" y2="{f(ref_bottom)}"/>')

    # The film.
    VH, T = H - 50, 16
    sel = ".post-art--pipeline-schedule"
    t_show = lambda t: 6 + 56 * t / axis           # % of the loop at which slot t is laid down
    span_opt, idle_opt, n_opt = summary["opt"]
    span_none, idle_none, _ = summary["none"]
    span_all, idle_all, _ = summary["all"]

    def box(t0, t1, rows):
        return [(X(t0), row_y[r] - 6) for r in rows] + [(X(t1), row_y[r] + gpus * pitch) for r in rows]

    # Close on the first bubbles of the two lower schedules, names in frame and room above for the headline.
    close = camera_view(box(0, 16, [1, 2]) + [(x0 - 150, row_y[1]), (X(8), row_y[1] - 100)], W, VH, 12, 10, 2.0)
    hud, windows = headlines([
        (2, 20, "Same work, same memory", "4 GPUS · 8 MICRO-BATCHES · ROOM FOR 3 ACTIVATIONS PER GPU"),
        (20, 40, "Hatched slots are idle GPUs", "NO OFFLOADING WAITS FOR MEMORY · OFFLOADING EVERYTHING WAITS FOR TRANSFERS"),
        (40, 60, "OptPipe finishes first", f"IT OFFLOADS ONLY {n_opt} ACTIVATIONS, WHERE THEY UNBLOCK WORK"),
        (62, 96, f"{span_opt} slots instead of {span_none} or {span_all}", f"IDLE TIME: {idle_opt}% INSTEAD OF {idle_none}% OR {idle_all}%"),
    ])
    css = [f"{sel} .pa-hud {{ opacity: 0; }}",
           f"{sel} .pa-playhead {{ opacity: 0; }}",
           "@media (prefers-reduced-motion: no-preference) {",
           f"  {sel} .pa-camera {{ transform-origin: 0 0; animation: pa-ps-cam {T}s cubic-bezier(.45, 0, .35, 1) infinite; }}",
           f"  {sel} .pa-playhead {{ animation: pa-ps-play {T}s linear infinite; }}",
           f"  {sel} .pa-band {{ animation: pa-ps-band {T}s linear infinite; }}"]
    css += [f"  {sel} .pa-s{t} {{ animation: pa-ps-s{t} {T}s linear infinite; }}" for t in range(axis)]
    css += [f"  {sel} .{c} {{ animation: pa-ps-{c[3:]} {T}s linear infinite; }}" for c, _, _ in windows]
    # Open on the finished race rather than on empty lanes; the film replays from there.
    css.append(f"  {sel} :is(.pa-camera, .pa-camera *, .pa-hud, .pa-band, .pa-playhead) {{ animation-delay: {-0.7 * T:.1f}s; }}")
    css.append("}")
    css.append(f"@keyframes pa-ps-cam {{ 0% {{ {WHOLE_VIEW} }} 5%, 24% {{ {close} }} 34%, 100% {{ {WHOLE_VIEW} }} }}")
    dx = axis * sw
    css.append(f"@keyframes pa-ps-play {{ 0%, {t_show(0):.1f}% {{ opacity: 0; transform: translateX(0px); }} "
               f"{t_show(0) + 0.5:.1f}% {{ opacity: 1; transform: translateX(0px); }} "
               f"{t_show(span_all):.1f}% {{ opacity: 1; transform: translateX({span_all * sw:.1f}px); }} "
               f"{t_show(span_all) + 2:.1f}%, 100% {{ opacity: 0; transform: translateX({span_all * sw:.1f}px); }} }}")
    css.append("@keyframes pa-ps-band { 0%, 1% { opacity: 0; } 3%, 95% { opacity: 1; } 97.5%, 100% { opacity: 0; } }")
    for t in range(axis):
        a_ = t_show(t)
        css.append(f"@keyframes pa-ps-s{t} {{ 0%, {a_:.2f}% {{ opacity: 0; }} {a_ + 0.8:.2f}%, 95% {{ opacity: 1; }} 98%, 100% {{ opacity: 0; }} }}")
    for c, a_, b_ in windows:
        css.append(window_keyframes("pa-ps-" + c[3:], a_, b_, 0.8))

    # Caption and legend, fixed below the film.
    base = H - 26
    legend = [f'<text class="pa-label pa-label-strong" x="24" y="{base}">SAME PIPELINE · SAME MEMORY</text>']
    lx = W - 336
    for c in "FBW":
        legend.append(f'<rect class="{cls[c]}" x="{lx}" y="{base - 8}" width="10" height="8" rx="1"/>'
                      f'<text class="pa-label" x="{lx + 15}" y="{base}">{c}</text>')
        lx += 40
    legend.append(f'<rect class="pa-idle" x="{lx}" y="{base - 8}" width="10" height="8" fill="url(#pa-ps-hatch)"/>'
                  f'<text class="pa-label" x="{lx + 15}" y="{base}">IDLE</text>')
    lx += 62
    legend.append(f'<rect class="pa-xfer" x="{lx}" y="{base - 5}" width="16" height="3"/>'
                  f'<text class="pa-label" x="{lx + 21}" y="{base}">TRANSFER</text>')
    body = ["<style>\n" + "\n".join(css) + "\n</style>"] + film(W, VH, out, hud, "pa-ps") + legend
    return svg(W, H, "pipeline-schedule", "\n".join(body) + "\n",
               f"The same pipeline of four GPUs and eight micro-batches, with room for three activations per GPU, under three "
               f"schedules on one time axis. Offloading every activation takes {span_all} slots with {idle_all}% of GPU time idle; "
               f"not offloading takes {span_none} slots with {idle_none}% idle; OptPipe offloads {n_opt} activations and takes "
               f"{span_opt} slots with {idle_opt}% idle")


def share_images(only=()):
    """Render each post's drawing to <post>/featured.png for link previews; with names, only those posts."""
    chrome = shutil.which("google-chrome") or shutil.which("chromium") or CHROME
    if not Path(chrome).exists():
        sys.exit("Google Chrome is needed for --share")
    css = (ROOT / "assets" / "css" / "custom.css").read_text(encoding="utf-8")
    # The drawing styles are single-line rules whose selectors start with .post-art.
    rules = "\n".join(line for line in css.splitlines() if line.startswith(".post-art"))
    for index in sorted((ROOT / "content" / "post").glob("*/index.md")):
        match = re.search(r"^card_art:\s*(\S+)", index.read_text(encoding="utf-8"), re.M)
        if not match or (only and index.parent.name not in only):
            continue
        drawing = (OUT / f"{match.group(1)}.svg").read_text(encoding="utf-8")
        page = (
            "<!doctype html><meta charset=utf-8><style>"
            "html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:#fafbf8}"
            "body{display:grid;place-items:center;color:#1f2a25;"
            "--pa-paper:#fafbf8;--pa-accent:#27654f;--pa-x:#13805a;--pa-y:#c47a1c}"
            ".post-art{display:block;width:1140px;height:600px}"
            + rules + "</style>" + drawing
        )
        target = index.parent / "featured.png"
        with tempfile.TemporaryDirectory() as tmp:
            html = Path(tmp) / "card.html"
            html.write_text(page, encoding="utf-8")
            subprocess.run([chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                            "--force-device-scale-factor=1", "--window-size=1200,630", "--force-prefers-reduced-motion",
                            f"--screenshot={target}", html.as_uri()],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print("wrote", target)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, make in [("processor-grid", processor_grid), ("solve-time", solve_time),
                       ("online-preconditioner", online_preconditioner), ("pipeline-schedule", pipeline_schedule)]:
        (OUT / f"{name}.svg").write_text(make(), encoding="utf-8")
        print("wrote", OUT / f"{name}.svg")
    args = sys.argv[1:]
    if "--share" in args:
        share_images([a for a in args[args.index("--share") + 1:] if not a.startswith("-")])


if __name__ == "__main__":
    main()
