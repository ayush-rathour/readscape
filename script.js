/*
  Readscape reader: PDF loading, page layout, page turning, zoom, input,
  text and links, sound. Loaded before library.js, which shares these globals.
*/
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
/* without these, non-embedded and Asian fonts can render wrong or go missing */
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/";
const openPdf = (data) =>
  pdfjsLib.getDocument({
    data,
    cMapUrl: PDFJS + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: PDFJS + "standard_fonts/",
    isEvalSupported: false, // stops a malicious PDF running code
  }).promise;
/* largest canvas that iPhones and iPads will draw */
const MAX_PIXELS = 16777216;
const $ = (id) => document.getElementById(id);
const noteEl = $("note"), // status and toast line
  book = $("book"),
  desk = $("desk"),
  msg = $("msg"),
  drop = $("drop");
/* library.js restores this; empty because the welcome text already says it */
const PROMPT = "";
msg.textContent = PROMPT;
let pdf,
  N = 0,
  s = 0,
  W,
  H,
  ratio,
  double,
  turn = null,
  drag = null,
  muted = false,
  audio;
const cache = new Map(); // page number -> promise of its canvas
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const el = (cls, parent) => {
  const d = document.createElement("div");
  d.className = cls;
  parent.append(d);
  return d;
};

/* ---------- loading and rendering ---------- */
let loadId = 0;
async function load(file, start) {
  const id = ++loadId;
  noteEl.textContent = "Opening your book…";
  try {
    const doc = await openPdf(await file.arrayBuffer());
    const v = (await doc.getPage(1)).getViewport({ scale: 1 });
    if (id !== loadId) return false;
    pdf?.destroy();
    pdf = doc;
    N = doc.numPages;
    ratio = v.width / v.height;
    s = 0;
    double = undefined;
    noteEl.textContent = "";
    $("shelf").hidden = drop.hidden = true;
    book.hidden = $("bar").hidden = false;
    layout();
    goTo(start || 1);
    return true;
  } catch (e) {
    if (id === loadId)
      noteEl.textContent =
        e.name === "PasswordException"
          ? "This PDF is password protected. Choose an unlocked copy."
          : "That file could not be opened. Choose a different PDF.";
    return false;
  }
}
function render(n) {
  if (!cache.has(n)) {
    const job = raster(pdf, n);
    cache.set(n, job);
    /* a failed page is tried again next time instead of staying blank */
    job.catch(() => cache.get(n) === job && cache.delete(n));
  }
  return cache.get(n);
}
async function raster(doc, n, zoom = 1) {
  const page = await doc.getPage(n),
    base = page.getViewport({ scale: 1 });
  const fit = Math.min(W / base.width, H / base.height);
  /* one canvas pixel per screen pixel, so nothing gets resampled */
  const dpr = Math.min(
    devicePixelRatio * zoom,
    Math.sqrt(MAX_PIXELS / (base.width * base.height * fit * fit)),
  );
  const c = document.createElement("canvas");
  c.width = Math.floor(base.width * fit * dpr);
  c.height = Math.floor(base.height * fit * dpr);
  c.style.width = c.width / dpr + "px";
  c.style.height = c.height / dpr + "px";
  const vp = page.getViewport({ scale: fit * dpr });
  await page.render({ canvasContext: c.getContext("2d"), viewport: vp })
    .promise;
  return c;
}
const isHardCover = (n) => n === 1 || (double && n === N && N % 2 === 0);

/* n = 0 is blank paper; outside the book shows nothing */
function fill(page, n) {
  page.dataset.n = n;
  /* left = bound on its right edge (a lone page's blank back is mirrored) */
  page.classList.toggle("left", double ? n % 2 === 0 : n === 0);
  page.classList.toggle("cover", N > 1 && isHardCover(n));
  page.classList.toggle("solo", N === 1);
  page.replaceChildren();
  page.style.visibility = n < 0 || n > N ? "hidden" : "";
  if (n > 0 && n <= N)
    render(n)
      .then((c) => {
        if (page.dataset.n == n) page.append(c);
      })
      .catch(() => {});
}

/* ---------- layout ---------- */
function layout() {
  if (!pdf) return;
  let page = 1;
  if (desk.clientHeight > 0) {
    turn = drag = null;
    cache.clear();
    page = current();
  }
  const aw = desk.clientWidth - 52, // room for the page edges
    ah = desk.clientHeight - 16;
  const one = Math.min(aw, ah * ratio),
    two = Math.min(aw / 2, ah * ratio);
  double = N > 1 && two >= one * 0.85;
  W = 2 * Math.floor((double ? two : one) / 2);
  H = Math.floor(W / ratio);
  s = double ? Math.floor(page / 2) : Math.max(1, page);
  draw();
}
const current = () =>
  double === undefined ? 1 : double ? Math.max(1, s * 2) : s;
const last = () => (double ? Math.floor(N / 2) : N);

function slot(x, n) {
  const b = el("box", book);
  b.style.left = x + "px";
  const p = el("page", b);
  fill(p, n);
  return b;
}
/* page outline: round outer corners; inner pages dip in a V at the spine */
const R = 10, // outer corner
  DIP = 9; // depth of the V
function outlines() {
  const e = Math.round(Math.min(96, W * 0.15));
  const shape = (flip, dip) => {
    const x = (v) => (flip ? W - v : v);
    const top = dip
      ? `M ${x(0)} ${DIP} C ${x(e * 0.08)} ${DIP * 0.4} ${x(e * 0.4)} 0 ${x(e)} 0`
      : `M ${x(0)} 0`;
    const end = dip
      ? `L ${x(e)} ${H} C ${x(e * 0.4)} ${H} ${x(e * 0.08)} ${H - DIP * 0.4} ${x(0)} ${H - DIP}`
      : `L ${x(0)} ${H}`;
    return `path("${top} L ${x(W - R)} 0 Q ${x(W)} 0 ${x(W)} ${R} L ${x(W)} ${H - R} Q ${x(W)} ${H} ${x(W - R)} ${H} ${end} Z")`;
  };
  return `--r:${shape(false, true)};--l:${shape(true, true)};--cr:${shape(false)};--cl:${shape(true)}`;
}
/* a closed front or back cover sits in the middle */
const centre = (i) =>
  !double ? 0 : i === 0 ? -W / 2 : 2 * i === N ? W / 2 : 0;
/* which page numbers lie flat on the left and right right now */
function flatPages() {
  let left = s ? 2 * s : -1,
    right = double ? 2 * s + 1 : s;
  /* during a turn, the page being uncovered is already underneath */
  if (turn) {
    const forward = turn.dir > 0;
    if (!double) right = forward ? s + 1 : s;
    else if (forward) right = 2 * s + 3;
    else left = s > 1 ? 2 * s - 2 : -1;
  }
  return { left, right };
}

/* rebuild the book on screen */
function draw() {
  resetZoom(); // cssText below also clears the zoom styles
  book.replaceChildren();
  book.style.cssText = `width:${double ? 2 * W : W}px;height:${H}px;--w:${W}px;--h:${H}px;${outlines()}`;
  book.classList.toggle("solo", N === 1);
  $("bar").classList.toggle("solo", N === 1);

  const rightX = double ? W : 0;
  const { left, right } = flatPages();
  edges();
  if (double) slot(0, left);
  slot(rightX, right);

  if (turn) build(rightX);
  else settle();
}

/* everything to update once the pages are at rest */
function settle() {
  book.style.transform = `translateX(${centre(s)}px)`;
  showText(); // links always, selectable text only in text mode
  $("page").value = current();
  $("page").max = N;
  $("total").textContent = N;
  savePage(current());
  showMark();
  preload();
}

/* keep nearby pages ready and forget far away ones */
function preload() {
  const now = current();
  for (const n of cache.keys()) if (Math.abs(n - now) > 5) cache.delete(n);
  for (let n = now - 2; n <= now + 4; n++)
    if (n > 0 && n <= N) render(n).catch(() => {});
}

/* thickness of the read and unread page stacks */
function edges() {
  const seen = double ? Math.min(N, 2 * s + 1) : s;
  const read = N > 1 ? (seen - 1) / (N - 1) : 1;
  const tip = `About ${Math.round(read * 10) * 10}% read`;
  for (const [side, part] of [
    ["before", read],
    ["after", 1 - read],
  ]) {
    const e = el("edge " + side, book);
    /* short PDFs get thin stacks; a single sheet gets none */
    const max = N > 1 ? Math.min(18, Math.ceil(N / 8) + 2) : 0;
    const t = part && max ? Math.max(2, Math.round(part * max)) : 0;
    /* tucked under the page so the rounded corners have no gap */
    e.hidden = !t;
    e.style.width = t + R + "px";
    e.title = tip;
  }
}

/* ---------- the turning sheet ---------- */
function build(rightX) {
  const { dir } = turn,
    mirror = double && dir < 0;
  let front,
    back = 0;
  if (!double) front = dir > 0 ? s : s - 1;
  else if (dir > 0) {
    front = 2 * s + 1;
    back = 2 * s + 2;
  } else {
    front = 2 * s;
    back = 2 * s - 1;
  }
  const box = el("box", book);
  box.style.left = (mirror ? 0 : rightX) + "px";
  const f = el("face", box);
  fill(el("page", f), front);
  const under = el("clip", box);
  const b = el("face", box);
  fill(el("page", b), back);
  const over = el("clip", box);
  turn.rigid = isHardCover(front) || isHardCover(back);
  turn.parts = {
    box,
    f,
    b,
    under,
    over,
    us: el("strip", under),
    os: el("strip", over),
    mirror,
  };
  paint();
}
/* paper bends but does not stretch */
function limit(P) {
  for (let i = 0; i < 3; i++)
    for (const y of [0, H]) {
      const max = Math.hypot(W, turn.g - y),
        d = Math.hypot(P.x, P.y - y);
      if (d > max) {
        P.x *= max / d;
        P.y = y + ((P.y - y) * max) / d;
      }
    }
  return P;
}
function half(poly, f) {
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length],
      a = f(p),
      b = f(q);
    if (a <= 0) out.push(p);
    if (a * b < 0) {
      const t = a / (a - b);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  });
  return out;
}
const clip = (pts, flip) =>
  pts.length
    ? `polygon(${pts.map((p) => `${flip ? W - p.x : p.x}px ${p.y}px`).join()})`
    : "polygon(0 0,0 0,0 0)";

/* how far the sheet has turned, from 0 to PI */
const turnAngle = () => Math.acos(clamp(turn.P.x / W, -1, 1));

/* draw one frame of the turning sheet */
function paint() {
  const phi = turnAngle();
  if (double) slideBook(phi);
  if (turn.rigid) paintCover(phi);
  else paintPaper();
}

/* glide the book between the centred cover and the open spread */
function slideBook(phi) {
  const from = centre(s),
    to = centre(s + turn.dir);
  book.style.transform = `translateX(${from + ((to - from) * phi) / Math.PI}px)`;
}

/* hard covers swing flat, like a door */
function paintCover(phi) {
  const { f, b, under, over, mirror } = turn.parts;
  const m = mirror ? -1 : 1,
    frontShowing = phi < Math.PI / 2;
  under.hidden = over.hidden = true;
  f.hidden = !frontShowing;
  b.hidden = frontShowing;
  f.style.transformOrigin = mirror ? "100% 0" : "0 0";
  b.style.transformOrigin = mirror ? "0 0" : "100% 0";
  f.style.transform = `rotateY(${-m * phi}rad)`;
  b.style.transform = `translateX(${-m * W}px) rotateY(${m * (Math.PI - phi)}rad)`;
}

/* soft pages fold: clip the front, mirror the back, add shadows */
function paintPaper() {
  const { P, g, parts } = turn,
    { f, b, under, over, us, os, mirror } = parts;
  const dx = W - P.x,
    dy = g - P.y,
    dist = Math.hypot(dx, dy);
  const page = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ];
  if (dist < 0.5) {
    f.style.clipPath = "";
    b.hidden = under.hidden = over.hidden = true;
    return;
  }
  b.hidden = under.hidden = over.hidden = false;
  const nx = dx / dist,
    ny = dy / dist,
    M = { x: (W + P.x) / 2, y: (g + P.y) / 2 };
  const side = (p) => (p.x - M.x) * nx + (p.y - M.y) * ny;
  const flat = half(page, side),
    flap = half(page, (p) => -side(p));
  const k = 2 * (M.x * nx + M.y * ny),
    a = 1 - 2 * nx * nx,
    c = -2 * nx * ny,
    d = 1 - 2 * ny * ny;
  f.style.clipPath = clip(flat, mirror);
  b.style.clipPath = clip(flap, !mirror);
  b.style.transform = mirror
    ? `matrix(${-a},${c},${-c},${d},${W - k * nx},${k * ny})`
    : `matrix(${-a},${-c},${c},${d},${a * W + k * nx},${c * W + k * ny})`;
  under.style.clipPath = clip(flap, mirror);
  over.style.clipPath = clip(
    flap.map((p) => {
      const t = 2 * side(p);
      return { x: p.x - t * nx, y: p.y - t * ny };
    }),
    mirror,
  );
  const len = Math.min(110, dist / 3) + 2,
    lift = Math.min(1, dist / 80);
  const angle = Math.atan2(ny, mirror ? -nx : nx),
    x = mirror ? W - M.x : M.x;
  const strip = (e, w, rot, bg) => {
    e.style.cssText = `width:${w}px;height:${4 * H}px;opacity:${lift};background:${bg};transform:translate(${x}px,${M.y}px) rotate(${rot}rad) translateY(-50%)`;
  };
  strip(
    us,
    len,
    angle,
    "linear-gradient(90deg,rgba(60,40,20,.38),transparent)",
  );
  strip(
    os,
    len * 1.3,
    angle + Math.PI,
    "linear-gradient(90deg,rgba(0,0,0,.26),rgba(255,255,255,.55) 22%,rgba(0,0,0,.08) 54%,transparent)",
  );
}

/* ---------- motion ---------- */
function begin(dir, y) {
  if (turn || !pdf || (dir > 0 ? s >= last() : s <= (double ? 0 : 1)))
    return false;
  const g = y < H / 4 ? 0 : y > H * 0.75 ? H : y;
  turn = { dir, g, P: { x: !double && dir < 0 ? -W : W, y: g } };
  draw();
  return true;
}
function release(speed) {
  const t = turn;
  let phi = turnAngle(),
    v = speed,
    off = t.P.y - t.g,
    then = performance.now();
  const K = t.rigid ? 22 : 34;
  if (Math.abs(v) > 2) {
    const min = Math.sqrt(2 * K * (1 - Math.sin(phi))) * 1.25 + 1.5;
    v = Math.sign(v) * Math.max(Math.abs(v), min);
  }
  if (speed) swish(t.rigid);
  if (matchMedia("(prefers-reduced-motion:reduce)").matches)
    return finish(v ? v > 0 : phi > Math.PI / 2);
  t.settling = true;
  requestAnimationFrame(function step(now) {
    if (turn !== t) return;
    const dt = Math.max(0, Math.min(0.032, (now - then) / 1000));
    then = now;
    v += (-K * Math.cos(phi) - 1.6 * v) * dt;
    phi += v * dt;
    off *= Math.exp(-6 * dt);
    if (phi <= 0 || phi >= Math.PI) return finish(phi >= Math.PI);
    t.P = limit({ x: W * Math.cos(phi), y: t.g + off });
    paint();
    requestAnimationFrame(step);
  });
}
function finish(over) {
  const { dir } = turn;
  if (!double && dir < 0) {
    if (!over) s--;
  } else if (over) s += dir;
  turn = null;
  draw();
}
function flip(dir, y = H) {
  if (!begin(dir, y)) return;
  const reverse = !double && dir < 0;
  const phi = reverse ? Math.PI - 0.25 : 0.25;
  turn.P = limit({
    x: W * Math.cos(phi),
    y: turn.g + (turn.g > H / 2 ? -1 : 1) * H * 0.06,
  });
  release(reverse ? -9 : 9);
}

/* ---------- zoom ---------- */
const MAX_ZOOM = 4;
let z = 1,
  panX = 0,
  panY = 0,
  sharpTimer;
function resetZoom() {
  z = 1;
  panX = panY = 0;
  clearTimeout(sharpTimer);
  desk.classList.remove("zoomed");
}
/* keeps the point (x, y) of the screen still while zooming */
function zoomTo(next, x, y) {
  if (!pdf || turn) return;
  const r = book.getBoundingClientRect(),
    cx = r.left + r.width / 2,
    cy = r.top + r.height / 2,
    old = z;
  z = clamp(next, 1, MAX_ZOOM);
  if (z < 1.02) z = 1;
  const k = z / old;
  panX += ((x ?? cx) - (cx - old * centre(s))) * (1 - k);
  panY += ((y ?? cy) - cy) * (1 - k);
  applyZoom();
  if (z !== old) {
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(sharpen, 200);
  }
}
function applyZoom() {
  const spare = (size, room) => Math.max(0, (size * z - room) / 2),
    off = z * centre(s),
    mx = spare(double ? 2 * W : W, desk.clientWidth),
    my = spare(H, desk.clientHeight);
  panX = z === 1 ? 0 : clamp(panX + off, -mx, mx) - off;
  panY = z === 1 ? 0 : clamp(panY, -my, my);
  book.style.scale = z;
  book.style.translate = `${panX}px ${panY}px`;
  desk.classList.toggle("zoomed", z > 1);
}
function pan(dx, dy) {
  panX += dx;
  panY += dy;
  applyZoom();
}
/* redraw the visible pages with more pixels, so zoomed text stays sharp */
function sharpen() {
  const zoom = z;
  for (const page of book.querySelectorAll(".page")) {
    const n = Number(page.dataset.n);
    if (n < 1 || n > N) continue;
    raster(pdf, n, zoom)
      .then((c) => {
        if (!page.isConnected || z !== zoom) return;
        const old = page.querySelector("canvas");
        old ? old.replaceWith(c) : page.append(c);
      })
      .catch(() => {});
  }
}
desk.addEventListener(
  "wheel",
  (e) => {
    if (!pdf) return;
    if (e.ctrlKey) {
      /* trackpad pinch, or Ctrl + scroll */
      e.preventDefault();
      const d = clamp(e.deltaY, -50, 50);
      zoomTo(z * Math.exp(-d / 100), e.clientX, e.clientY);
    } else if (z > 1) {
      e.preventDefault();
      pan(-e.deltaX, -e.deltaY);
    }
  },
  { passive: false },
);
$("zoomin").onclick = () => zoomTo(z * 1.5);
$("zoomout").onclick = () => zoomTo(z / 1.5);

/* ---------- input ---------- */
const point = (e) => {
  const r = book.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
const touches = new Map();
let tap = null; // a single tap waiting to see if a second one follows
function stopTap() {
  clearTimeout(tap?.timer);
  tap = null;
}
const spread = () => {
  const [a, b] = [...touches.values()];
  return {
    d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
};
book.onpointerdown = (e) => {
  /* in text mode the pointer selects text, so it must not turn pages */
  if (textMode || e.button || turn?.settling) return;
  /* a tap on a link opens it instead of turning the page */
  if (e.target.closest(".layer a")) return;
  if (e.isPrimary) touches.clear();
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  book.setPointerCapture(e.pointerId);
  if (touches.size > 1) {
    /* second finger: drop any half-made turn and pinch instead */
    drag = null;
    stopTap();
    if (turn) {
      turn = null;
      draw();
    }
    return;
  }
  if (turn) return;
  drag = {
    ...point(e),
    id: e.pointerId,
    moved: false,
    cx: e.clientX,
    cy: e.clientY,
  };
};
book.onpointermove = (e) => {
  const old = touches.get(e.pointerId);
  if (!old) return;
  const before = touches.size === 2 && spread();
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (before) {
    const after = spread();
    zoomTo((z * after.d) / before.d, after.x, after.y);
    if (z > 1) pan(after.x - before.x, after.y - before.y);
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  if (z > 1) {
    if (Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) > 6)
      drag.moved = true;
    pan(e.clientX - old.x, e.clientY - old.y);
    return;
  }
  const p = point(e),
    dx = p.x - drag.x;
  if (!drag.moved) {
    if (Math.abs(dx) < 6) return;
    if (!begin(dx < 0 ? 1 : -1, drag.y)) {
      drag = null;
      return;
    }
    drag.moved = true;
  }
  const reverse = !double && turn.dir < 0;
  const x = reverse ? -W + 2 * dx : W + 2 * dx * turn.dir;
  const now = performance.now();
  const P = limit({
    x: clamp(x, -W, W),
    y: turn.g + p.y - drag.y,
  });
  drag.vx =
    (P.x - turn.P.x) / Math.max(0.008, (now - (drag.t || now - 16)) / 1000);
  drag.t = now;
  turn.P = P;
  paint();
};
book.onpointerup = book.onpointercancel = (e) => {
  touches.delete(e.pointerId);
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (!d.moved) {
    if (e.type === "pointerup") tapped(d);
    return;
  }
  if (z > 1) return;
  const sin = Math.sin(turnAngle());
  const stale = performance.now() - d.t > 90 || Math.abs(d.vx) < 250;
  release(stale ? 0 : clamp(-d.vx / (W * Math.max(0.3, sin)), -12, 12));
};
/* one tap turns the page, two quick taps zoom */
function tapped(d) {
  const twice = tap && Math.hypot(d.cx - tap.x, d.cy - tap.y) < 30;
  stopTap();
  if (twice) return zoomTo(z > 1 ? 1 : 2.5, d.cx, d.cy);
  const dir = d.x < book.clientWidth * (double ? 0.5 : 0.3) ? -1 : 1;
  const doc = pdf;
  tap = {
    x: d.cx,
    y: d.cy,
    timer: setTimeout(() => {
      tap = null;
      if (pdf === doc && z === 1) flip(dir, d.y);
    }, 250),
  };
}
function goTo(value) {
  const n = clamp(Math.round(value) || current(), 1, N);
  turn = null;
  drag = null;
  s = double ? Math.floor(n / 2) : n;
  draw();
  $("page").value = n;
}
$("page").onchange = (e) => goTo(Number(e.target.value));
$("page").onfocus = (e) => e.target.select();
$("next").onclick = () => flip(1);
$("prev").onclick = () => flip(-1);
/* settings menu */
const help = $("keys");
function openSub(id) {
  for (const b of help.querySelectorAll("[data-sub]")) {
    b.setAttribute("aria-expanded", b.dataset.sub === id);
    $(b.dataset.sub).hidden = b.dataset.sub !== id;
  }
}
function showSettings(sub) {
  /* show only what applies here: reading or shelf */
  for (const el of help.querySelectorAll(".reading")) el.hidden = !pdf;
  for (const el of help.querySelectorAll(".shelf")) el.hidden = !!pdf;
  openSub(sub);
  if (!help.open) help.show(); /* floating: no backdrop */
}
$("setbtn").onclick = () => (help.open ? help.close() : showSettings());
for (const b of help.querySelectorAll("[data-sub]")) {
  b.onclick = () => openSub(b.dataset.sub);
  b.onpointerenter = (e) => e.pointerType === "mouse" && openSub(b.dataset.sub);
}
/* a press anywhere else closes the menu, without turning a page */
addEventListener(
  "pointerdown",
  (e) => {
    if (!help.open || help.contains(e.target) || $("setbtn").contains(e.target))
      return;
    help.close();
    if (book.contains(e.target)) e.stopPropagation();
  },
  true,
);

/* ---------- settings ---------- */
/* page theme, brightness and sound, remembered on this device */
const look = { theme: "original", dim: 100, sound: "on" };
try {
  Object.assign(look, JSON.parse(localStorage.getItem("readscape-look")));
} catch {}
function applyLook() {
  document.body.dataset.theme = look.theme;
  document.body.style.setProperty("--dim", look.dim / 100);
  $("dim").value = look.dim;
  /* filled part of the slider, which runs from 40 to 100 */
  $("dim").style.setProperty("--fill", ((look.dim - 40) / 60) * 100 + "%");
  $("dimout").textContent = look.dim + "%";
  for (const value of [look.theme, look.sound])
    help.querySelector(`[value="${value}"]`).checked = true;
  muted = look.sound === "off";
}
function saveLook() {
  applyLook();
  try {
    localStorage.setItem("readscape-look", JSON.stringify(look));
  } catch {}
}
help.oninput = (e) => {
  look[e.target.name || "dim"] = e.target.value;
  saveLook();
};
applyLook();

/* ---------- keyboard ---------- */
/* to add a shortcut, put it in the function for where it should work */

/* how far each arrow key moves a zoomed page */
const ARROW_PAN = {
  arrowleft: [80, 0],
  arrowright: [-80, 0],
  arrowup: [0, 80],
  arrowdown: [0, -80],
};

/* shortcuts that work on the shelf and while reading */
const ANYWHERE_KEYS = {
  s: () => showSettings(),
  m: () => toggleSound(),
  f: () => document.fullscreenEnabled && $("full").click(),
};

/* while the settings menu is open */
function menuKey(e, key) {
  if (key === "escape") {
    /* close only the menu, not the book behind it */
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  if (e.repeat) return;
  if (key === "s" || key === "?" || key === "escape") help.close();
  if (key === "m") toggleSound();
}

/* while a book is open */
function readingKey(e, key) {
  const space = key === " " && e.target.tagName !== "BUTTON";
  const forward =
    key === "arrowright" || key === "pagedown" || (space && !e.shiftKey);

  /* up to "g", keys repeat while held */
  if (z > 1 && ARROW_PAN[key]) pan(...ARROW_PAN[key]);
  else if (forward) flip(1);
  else if (key === "arrowleft" || key === "pageup" || space) flip(-1);
  else if (key === "home") goTo(1);
  else if (key === "end") goTo(N);
  else if (key === "+" || key === "=") zoomTo(z * 1.5);
  else if (key === "-") zoomTo(z / 1.5);
  else if (key === "0") zoomTo(1);
  else if (key === "g") $("page").focus();
  else if (e.repeat)
    return; // the keys below act once per press
  else if (key === "t") $("textmode").click();
  else if (key === "b") $("mark").click();
  else if (key !== "o" && key !== "?") return;
  e.preventDefault();
}

addEventListener("keydown", (e) => {
  /* leave browser shortcuts such as Alt+Left and Ctrl +/- alone */
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  /* dialogs handle their own keys */
  if ($("confirm").open || $("marks").open || $("adder").open) return;

  const key = e.key.toLowerCase();
  if (help.open) return menuKey(e, key);

  /* typing a page number */
  if (e.target.id === "page") {
    if (key === "enter" || key === "escape") e.target.blur();
    return;
  }

  if (Object.hasOwn(ANYWHERE_KEYS, key)) {
    e.preventDefault();
    if (!e.repeat) ANYWHERE_KEYS[key]();
    return;
  }

  if (pdf) readingKey(e, key);
  if (e.repeat) return;
  if (key === "o") openAdder();
  if (key === "?") showSettings("sub-hints");
});

/* ---------- files, full screen and window changes ---------- */
$("file").onchange = (e) => {
  addFiles([...e.target.files]);
  e.target.value = "";
};
const hasFile = (e) => e.dataTransfer.types.includes("Files");
addEventListener("dragover", (e) => {
  if (!hasFile(e)) return;
  e.preventDefault();
  document.body.classList.add("over");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("over");
});
addEventListener("drop", (e) => {
  if (!hasFile(e)) return;
  e.preventDefault();
  document.body.classList.remove("over");
  $("adder").close();
  addFiles([...e.dataTransfer.files]);
});
$("full").hidden = !document.fullscreenEnabled;
$("full").onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
let resizeTimer;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(layout, 150);
});

/* redraw when the window moves to a screen with a different density */
(function watchDensity() {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      layout();
      watchDensity();
    },
    { once: true },
  );
})();

/* ---------- text and links ---------- */
let textMode = false,
  noteTimer;
/* replaces any toast or timed message with plain text */
function setNote(text) {
  noteEl.classList.remove("toast");
  clearTimeout(noteTimer);
  noteEl.textContent = text;
}
function flashNote(text) {
  setNote(text);
  noteTimer = setTimeout(() => (noteEl.textContent = ""), 3000);
}
function showText() {
  const jobs = [...book.querySelectorAll(".page")]
    .filter((p) => p.dataset.n >= 1 && p.dataset.n <= N)
    .map((p) => addLayer(p, Number(p.dataset.n)).catch(() => null));
  Promise.all(jobs).then((found) => {
    if (textMode && found.length && found.every((f) => f === false))
      flashNote("No selectable text here. This page may be a scanned image.");
  });
}
async function addLayer(holder, n) {
  const mode = textMode,
    doc = pdf,
    page = await doc.getPage(n),
    base = page.getViewport({ scale: 1 }),
    scale = Math.min(W / base.width, H / base.height),
    viewport = page.getViewport({ scale });
  const [content, notes] = await Promise.all([
    page.getTextContent(),
    page.getAnnotations(),
  ]);
  if (
    mode !== textMode ||
    doc !== pdf ||
    holder.dataset.n != n ||
    !holder.isConnected ||
    holder.querySelector(".layer")
  )
    return null;
  const layer = el("layer", holder);
  layer.style.width = viewport.width + "px";
  layer.style.height = viewport.height + "px";
  layer.style.setProperty("--scale-factor", scale);
  if (mode)
    await pdfjsLib.renderTextLayer({
      textContentSource: content,
      container: el("textLayer", layer),
      viewport,
    }).promise;
  let links = 0;
  for (const note of notes) {
    if (note.subtype !== "Link" || !(note.url || note.dest)) continue;
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(note.rect);
    const a = document.createElement("a");
    a.style.cssText = `left:${Math.min(x1, x2)}px;top:${Math.min(y1, y2)}px;width:${Math.abs(x2 - x1)}px;height:${Math.abs(y2 - y1)}px`;
    if (note.url) {
      a.href = a.title = note.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    } else {
      a.href = "#";
      a.title = "Go to linked page";
      a.onclick = async (e) => {
        e.preventDefault();
        try {
          const dest =
            typeof note.dest === "string"
              ? await doc.getDestination(note.dest)
              : note.dest;
          const target =
            typeof dest[0] === "number"
              ? dest[0]
              : await doc.getPageIndex(dest[0]);
          if (pdf === doc) goTo(target + 1);
        } catch {
          flashNote("That link could not be opened.");
        }
      };
    }
    a.draggable = false;
    layer.append(a);
    links++;
  }
  return links > 0 || content.items.some((i) => i.str?.trim());
}
function setTextMode(on) {
  textMode = on;
  $("textmode").ariaPressed = String(on);
  book.classList.toggle("reading-text", on);
  setNote("");
  for (const l of book.querySelectorAll(".layer")) l.remove();
  if (on) {
    stopTap();
  } else {
    getSelection().removeAllRanges();
    $("selmenu").hidden = true;
  }
  if (!turn) showText();
}
$("textmode").onclick = () => setTextMode(!textMode);

async function copy(text, button) {
  const label = button.textContent;
  if (button.disabled) return;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
    button.disabled = true;
    setTimeout(() => {
      button.textContent = label;
      button.disabled = false;
    }, 1200);
  } catch {
    flashNote("Could not copy. Try Ctrl + C.");
  }
}
/* the small menu that follows a selection */
function placeMenu() {
  const menu = $("selmenu"),
    sel = getSelection();
  menu.hidden = !textMode || sel.isCollapsed || !book.contains(sel.anchorNode);
  if (menu.hidden) return;
  const r = sel.getRangeAt(0).getBoundingClientRect(),
    w = menu.offsetWidth,
    h = menu.offsetHeight,
    coarse = matchMedia("(pointer: coarse)").matches,
    /* touch screens show their own menu above, so ours goes below */
    below = coarse || r.top < h + 16;
  const x = r.left + r.width / 2 - w / 2,
    y = below ? r.bottom + (coarse ? 28 : 8) : r.top - h - 8;
  menu.style.left = clamp(x, 8, innerWidth - w - 8) + "px";
  menu.style.top = clamp(y, 8, innerHeight - h - 8) + "px";
}
document.addEventListener("selectionchange", placeMenu);
addEventListener("resize", placeMenu);
desk.addEventListener("wheel", () => requestAnimationFrame(placeMenu));
/* pressing a menu button must not clear the selection */
$("selmenu").onpointerdown = (e) => e.preventDefault();
$("selcopy").onclick = (e) => copy(getSelection().toString(), e.currentTarget);
$("selsearch").onclick = () =>
  open(
    "https://www.google.com/search?q=" +
      encodeURIComponent(getSelection().toString().trim().slice(0, 300)),
    "_blank",
    "noopener",
  );

/* ---------- sound ---------- */
function swish(rigid) {
  rustle(rigid ? 0.35 : 0.45, rigid ? 600 : 1800, rigid ? 0.2 : 0.14);
}
/* a short, dull scrape: one book sliding out past its neighbours */
function slide() {
  rustle(0.22, 950, 0.18);
}
function rustle(len, cutoff, volume) {
  /* browsers block audio until a click or key press (a wheel doesn't count) */
  if (muted || navigator.userActivation?.hasBeenActive === false) return;
  audio ??= new AudioContext();
  audio.resume();
  const buf = audio.createBuffer(1, audio.sampleRate * len, audio.sampleRate);
  const data = buf.getChannelData(0);
  let n = 0;
  for (let i = 0; i < data.length; i++) {
    n = 0.7 * n + 0.3 * (Math.random() * 2 - 1);
    data[i] = n * Math.sin((Math.PI * i) / data.length) ** 2 * 2;
  }
  const src = audio.createBufferSource(),
    low = audio.createBiquadFilter(),
    gain = audio.createGain();
  src.buffer = buf;
  src.playbackRate.value = 0.95 + Math.random() * 0.1;
  low.frequency.value = cutoff;
  gain.gain.value = volume;
  src.connect(low).connect(gain).connect(audio.destination);
  src.start();
}
function toggleSound() {
  look.sound = muted ? "on" : "off";
  saveLook();
}

/* show focus outlines only to keyboard users */
document.addEventListener("keydown", (e) => {
  if (e.key === "Tab") document.body.classList.add("using-keyboard");
});

document.addEventListener("pointerdown", () => {
  document.body.classList.remove("using-keyboard");
});
