"""Generate the line drawings shown on blog cards (assets/post-art/*.svg).

Each drawing is a monochrome technical sketch that uses currentColor, so the page sets
its colour in light and dark mode. Run from the repository root:

    python3 scripts/post_art.py

With --share, it also renders each drawing to content/post/<post>/featured.png (1200 x 630,
light theme) for every post whose front matter sets `card_art`. The theme uses a page's
featured image as its link-preview (og:image) picture. This step needs Google Chrome:

    python3 scripts/post_art.py --share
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

    # x[j] along the far edge (one segment per grid column), y[i] along the left edge.
    for c, u0 in enumerate(U):
        out.append(f'<polygon class="pa-vec pa-x" points="{pts([(u0, -28), (u0 + tw, -28), (u0 + tw, -18), (u0, -18)])}"/>')
    for r, v0 in enumerate(V):
        out.append(f'<polygon class="pa-vec pa-y" points="{pts([(-28, v0), (-18, v0), (-18, v0 + th), (-28, v0 + th)])}"/>')

    # Blocks of A, one per GPU, labelled on the plane.
    labels = []
    for r, v0 in enumerate(V):
        for c, u0 in enumerate(U):
            out.append(f'<polygon class="pa-tile" points="{pts([(u0, v0), (u0 + tw, v0), (u0 + tw, v0 + th), (u0, v0 + th)])}"/>')
            labels.append(f'<text class="pa-gpu" x="{u0 + 6}" y="{v0 + 13}">GPU {r * cols + c + 1}</text>')
    out.append(f'<g transform="{plane}">' + "".join(labels) + "</g>")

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
            out.append('<g class="pa-stems">' + "".join(stems) + "</g>")

    # AllReduce_R: the two GPUs of each grid column; AllReduce_C: the four GPUs of each grid row.
    for u0 in U:
        u = u0 + tw * 0.3
        out.append(line(u, V[0] + th * 0.55, u, V[1] + th * 0.55, "pa-link pa-link-r"))
        out.extend(dot(u, v0 + th * 0.55, "pa-node pa-node-r") for v0 in V)
    for v0 in V:
        v = v0 + th * 0.8
        out.append(line(U[0] + tw * 0.62, v, U[-1] + tw * 0.62, v, "pa-link pa-link-c"))
        out.extend(dot(u0 + tw * 0.62, v, "pa-node pa-node-c") for u0 in U)

    # Vector names, in screen space.
    xx, xy = P(-6, -23)
    yx, yy = P(-23, -6)
    out.append(f'<text class="pa-name pa-name-x" x="{f(xx - 4)}" y="{f(xy + 4)}" text-anchor="end">x</text>')
    out.append(f'<text class="pa-name pa-name-y" x="{f(yx - 2)}" y="{f(yy - 6)}" text-anchor="middle">y</text>')

    # Legend.
    base = H - 34
    sub = '<tspan dy="3" font-size="8">{}</tspan>'
    out.append(f'<text class="pa-label pa-label-strong" x="24" y="{base}">A · 2 × 4 PROCESSOR GRID</text>')
    out.append(f'<line class="pa-link pa-link-r" x1="{W - 330}" y1="{base - 4}" x2="{W - 306}" y2="{base - 4}"/>')
    out.append(f'<text class="pa-label" x="{W - 298}" y="{base}">ALLREDUCE{sub.format("R")}<tspan dy="-3"> → x</tspan></text>')
    out.append(f'<line class="pa-link pa-link-c" x1="{W - 168}" y1="{base - 4}" x2="{W - 144}" y2="{base - 4}"/>')
    out.append(f'<text class="pa-label" x="{W - 136}" y="{base}">ALLREDUCE{sub.format("C")}<tspan dy="-3"> → y</tspan></text>')
    return svg(W, H, "processor-grid", "\n".join(out) + "\n",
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


def share_images():
    """Render each post's drawing to <post>/featured.png for link previews."""
    chrome = shutil.which("google-chrome") or shutil.which("chromium") or CHROME
    if not Path(chrome).exists():
        sys.exit("Google Chrome is needed for --share")
    css = (ROOT / "assets" / "css" / "custom.css").read_text(encoding="utf-8")
    # The drawing styles are single-line rules whose selectors start with .post-art.
    rules = "\n".join(line for line in css.splitlines() if line.startswith(".post-art"))
    for index in sorted((ROOT / "content" / "post").glob("*/index.md")):
        match = re.search(r"^card_art:\s*(\S+)", index.read_text(encoding="utf-8"), re.M)
        if not match:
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
                            "--force-device-scale-factor=1", "--window-size=1200,630",
                            f"--screenshot={target}", html.as_uri()],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print("wrote", target)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, make in [("processor-grid", processor_grid), ("solve-time", solve_time)]:
        (OUT / f"{name}.svg").write_text(make(), encoding="utf-8")
        print("wrote", OUT / f"{name}.svg")
    if "--share" in sys.argv[1:]:
        share_images()


if __name__ == "__main__":
    main()
