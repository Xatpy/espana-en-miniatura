// The miniatures: one canvas laid over the map. Every city gets its size from its
// neighbours, so close cities share the room instead of hiding each other.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TARGET = [[3.5, 54], [4.5, 78], [5.5, 104], [6.5, 134], [8, 190], [9, 230], [10, 290], [11, 360], [13, 480]];
const TOP = 0.495, HEIGHT = 0.84; // image top above the slab centre, and image height, in widths
const TIERS = ["s", "m", "l"], PIXELS = { s: 320, m: 640, l: 1024 };
const FONT = 'Overpass, sans-serif';
const OUTLINE = [[0.5, 0.04], [0.8, 0.22], [0.98, 0.58], [0.5, 0.97], [0.02, 0.58], [0.2, 0.22]]; // clickable shape, in image units
const HALO = "#fff", INK = "#0c1a30", BLUE = "#1a66d2";
const still = matchMedia("(prefers-reduced-motion: reduce)");

function wanted(z) {
  const i = TARGET.findIndex((p) => p[0] >= z);
  if (i < 1) return TARGET.at(i).at(1);
  const [[z0, a], [z1, b]] = [TARGET[i - 1], TARGET[i]];
  return a + ((b - a) * (z - z0)) / (z1 - z0);
}

/** `badge(city)` may give a background colour for its name. */
export function createMinis(map, cities, { onReserve, badge = () => null }) {
  const canvas = Object.assign(document.createElement("canvas"), { className: "minis" });
  canvas.setAttribute("aria-hidden", "true");
  map.getCanvasContainer().append(canvas);
  const ctx = canvas.getContext("2d");
  const pen = document.createElement("canvas").getContext("2d");

  const make = (c) => {
    const y = Math.sin((c.lat * Math.PI) / 180);
    return { c, x: c.lon / 360, y: -Math.log((1 + y) / (1 - y)) / (4 * Math.PI), weight: clamp(0.72 + 0.28 * Math.log10(c.pop / 1e5), 0.6, 1.1), from: 0, pics: {}, asked: {}, born: 0, lift: 0, ink: 0 };
  };
  const items = cities.map(make); // most populated first
  const byIne = new Map(items.map((m) => [m.c.ine, m]));
  let lot = null, selected = null, hovered = null, away = null, screen = 1, least = 50;
  let W = 0, H = 0, dpr = 1, view = "", sizedAt = NaN, shown = [], dots = [], labels = [];

  // Distance between two cities in world widths; a miniature needs less height than width.
  const gap = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y) / 0.66);
  const world = (z) => 512 * 2 ** z;

  function measure() {
    ({ clientWidth: W, clientHeight: H } = map.getContainer());
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    screen = clamp(Math.min(W / 900, H / 760), 0.7, 1.1);
    least = 58 * clamp(screen, 0.72, 1);
    // Zoom from which a city fits at the least size beside every more populated one.
    // It never depends on the view, so nothing blinks while panning or zooming in.
    items.forEach((m, i) => {
      let near = Infinity;
      for (let j = 0; j < i; j++) near = Math.min(near, gap(m, items[j]));
      m.from = Math.log2(least / (near * 512));
    });
    view = ""; sizedAt = NaN;
    onReserve(items.map((m) => ({ c: m.c, widths: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((z) => (z >= m.from ? width(m, z, items) : 0)) })));
  }

  const target = (m, z) => (m === lot ? 120 : Math.max(least, wanted(z) * screen * m.weight));
  function width(m, z, others) {
    const mine = target(m, z), scale = world(z);
    let w = mine;
    for (const o of others) {
      if (o === m || z < o.from) continue;
      const room = 2 * gap(m, o) * scale;
      if (room >= mine + 540) continue;
      const theirs = target(o, z);
      if (room >= mine + theirs) continue;
      const share = clamp((room * mine) / (mine + theirs), least, Math.max(least, room - least));
      const arrived = clamp((z - o.from) / 0.12, 0, 1); // give way gradually to a newcomer
      w = Math.min(w, mine + (share - mine) * arrived);
    }
    return Math.max(least, w);
  }

  // --- Images -------------------------------------------------------------------------
  async function ask(m, tier, priority = "auto") {
    if (m === lot || m.asked[tier]) return;
    m.asked[tier] = true;
    try {
      const r = await fetch(`img/${tier}/${m.c.ine}.webp`, { priority });
      if (!r.ok) return; // stays asked: a missing picture is not requested again and again
      const pic = await createImageBitmap(await r.blob());
      if (tier === "s") m.born = performance.now();
      m.pics[tier] = pic;
      redraw();
    } catch { setTimeout(() => { m.asked[tier] = false; }, 4000); } // no network: try again later
  }
  const tierFor = (w) => TIERS.find((t) => PIXELS[t] >= w * dpr * 0.92) ?? "l";
  function best(m, w) {
    const i = TIERS.indexOf(tierFor(w));
    for (let k = i; k < 3; k++) if (m.pics[TIERS[k]]) return m.pics[TIERS[k]];
    for (let k = i - 1; k >= 0; k--) if (m.pics[TIERS[k]]) return m.pics[TIERS[k]];
    return null;
  }
  // Once the map rests: sharper images for what is on screen, and free the big ones that left it.
  function settle() {
    const here = new Set(shown);
    for (const m of shown) { const t = tierFor(m.w); if (t !== "s") ask(m, t); }
    for (const m of items) if (!here.has(m)) for (const t of ["m", "l"]) if (m.pics[t]) { m.pics[t].close(); m.pics[t] = null; m.asked[t] = false; }
  }

  // --- Drawing ------------------------------------------------------------------------
  function diamond(m, w, tone, side) { // plain slab: a plot without miniature, or one still loading
    const { px, py } = m, a = w * 0.47, b = w * 0.27, d = w * 0.05;
    const poly = (fill, ...p) => { ctx.fillStyle = fill; ctx.beginPath(); for (const [x, y] of p) ctx.lineTo(px + x, py + y); ctx.fill(); };
    poly(side, [-a, 0], [0, b], [a, 0], [a, d], [0, b + d], [-a, d]);
    poly(tone, [0, -b], [a, 0], [0, b], [-a, 0]);
  }

  function tag(m, size, chosen) {
    const back = chosen ? BLUE : badge(m.c), key = `${size}${back}`;
    if (m.tag?.key === key) return m.tag;
    const font = `700 ${size}px ${FONT}`;
    pen.font = font;
    const text = chosen ? m.c.label : m.c.short, pad = chosen ? 13 : back ? 7 : 4, w = Math.ceil(pen.measureText(text).width) + pad * 2, h = Math.ceil(size * (chosen ? 1.75 : 1.25)) + 4, mid = h / 2 + size * 0.09;
    const c = m.tag?.pic ?? document.createElement("canvas"), g = c.getContext("2d");
    c.width = w * dpr; c.height = h * dpr;
    g.scale(dpr, dpr);
    Object.assign(g, { font, textBaseline: "middle", lineJoin: "round" });
    if (back) { g.fillStyle = back; g.beginPath(); g.roundRect(0, 0, w, h, 7); g.fill(); }
    if (chosen) { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.roundRect(3, 3, w - 6, h - 6, 4.5); g.stroke(); } // a road sign
    if (!back) { g.fillStyle = "rgb(255 255 255 / .92)"; g.beginPath(); g.roundRect(0, 1, w, h - 2, 5); g.fill(); /* melts into the land, a clean tag on the sea */ }
    g.fillStyle = back ? "#fff" : INK;
    g.fillText(text, pad, mid);
    return (m.tag = { key, pic: c, w, h });
  }

  const ease = (t) => 1 - (1 - t) ** 3;
  let last = 0, ticking = 0;
  function draw(now = performance.now()) {
    const z = map.getZoom(), o = map.project([0, 0]), S = world(z), dt = clamp(now - last, 0, 50);
    last = now;
    view = `${z},${o.x},${o.y}`;
    const resized = z !== sizedAt;
    sizedAt = z;
    shown = []; dots = [];
    for (const m of lot ? [lot, ...items] : items) {
      m.px = o.x + m.x * S; m.py = o.y + m.y * S;
      const inside = m.px > -300 && m.px < W + 300 && m.py > -300 && m.py < H + 330;
      const on = z >= m.from || m.c === selected;
      if (resized || on !== m.on) m.w = 0;
      if (on && !m.on) m.born = now;
      m.on = on;
      if (!inside) continue;
      if (on) { m.w ||= width(m, z, items); shown.push(m); ask(m, "s"); }
      else if (z > m.from - 1.5) { dots.push(m); if (z > m.from - 0.6) ask(m, "s", "low"); }
    }
    let busy = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // A finished miniature that has no room yet: a small dot that invites to zoom in.
    ctx.fillStyle = BLUE; ctx.strokeStyle = HALO; ctx.lineWidth = 2;
    for (const m of dots) { ctx.beginPath(); ctx.arc(m.px, m.py, 5.5 * screen + (m === hovered ? 2 : 0), 0, 7); ctx.fill(); ctx.stroke(); }

    shown.sort((a, b) => a.py - b.py); // the southern one stands in front
    ctx.imageSmoothingQuality = "medium";
    for (const m of shown) {
      if (m === away) continue; // it is flying in the viewer
      const up = m === hovered ? 1 : 0;
      if (m.lift !== up) { m.lift = still.matches ? up : clamp(m.lift + (up ? dt : -dt) / 140, 0, 1); busy ||= m.lift !== up; }
      const pic = best(m, m.w);
      if (!pic) { diamond(m, m.w, m === lot ? "#d3deec" : "#e6ecf4", m === lot ? "#8498b5" : "#b9c6d8"); continue; }
      const age = still.matches ? 1 : clamp((now - m.born) / 260, 0, 1), grown = ease(age);
      busy ||= age < 1;
      const k = m.w * (0.8 + 0.2 * grown) * (1 + 0.05 * m.lift);
      ctx.globalAlpha = grown;
      ctx.drawImage(pic, m.px - k / 2, m.py - k * TOP - 7 * m.lift, k, k * HEIGHT);
      ctx.globalAlpha = 1;
    }

    // Names: the selected city first, then by population, only where they can be read.
    const order = [...shown].sort((a, b) => (b.c === selected) - (a.c === selected) || (b === hovered) - (a === hovered) || b.c.pop - a.c.pop);
    const taken = [];
    labels = [];
    for (const m of order) {
      const t = tag(m, Math.round(clamp(8.5 + m.w / 19, 13, 21)), m.c === selected), x = m.px > 0 && m.px < W ? clamp(m.px - t.w / 2, 4, Math.max(4, W - t.w - 4)) : m.px - t.w / 2, y = m.py + m.w * 0.3 - (m.c === selected ? 0 : 2);
      const box = [x - 2, y, x + t.w + 2, y + t.h]; // names never touch each other
      const hits = (b) => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3];
      const free = m.c === selected || m === hovered || !(taken.some(hits) || shown.some((q) => q.c.pop > m.c.pop && hits([q.px - q.w * 0.28, q.py - q.w * 0.12, q.px + q.w * 0.28, q.py + q.w * 0.12])));
      const ink = free ? 1 : 0;
      if (m.ink !== ink) { m.ink = still.matches ? ink : clamp(m.ink + (ink ? dt : -dt) / 130, 0, 1); busy ||= m.ink !== ink; }
      if (free) { taken.push(box); labels.push([m, box]); }
      if (!m.ink) continue;
      ctx.globalAlpha = m.ink;
      ctx.drawImage(t.pic, Math.round(x * dpr) / dpr, Math.round(y * dpr) / dpr, t.w, t.h);
    }
    ctx.globalAlpha = 1;
    clearTimeout(settle.timer);
    settle.timer = setTimeout(settle, 120);
    if (busy) redraw();
  }
  function redraw() {
    ticking ||= requestAnimationFrame((now) => { ticking = 0; draw(now); });
  }

  // Drawn in the same frame as the map, and only when the view really changed.
  map.on("render", () => {
    const o = map.project([0, 0]);
    if (view !== `${map.getZoom()},${o.x},${o.y}`) { cancelAnimationFrame(ticking); ticking = 0; draw(); }
  });
  map.on("resize", () => { measure(); draw(); });
  document.fonts.load(`700 20px ${FONT}`).finally(() => { for (const m of items) m.tag = null; redraw(); });
  measure();
  draw();

  function within(m, x, y) {
    const u = (x - m.px) / m.w + 0.5, v = ((y - m.py) / m.w + TOP) / HEIGHT;
    let inside = false;
    for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
      const [a, b] = OUTLINE[i], [c, d] = OUTLINE[j];
      if (b > v !== d > v && u < ((c - a) * (v - b)) / (d - b) + a) inside = !inside;
    }
    return inside;
  }

  return {
    select(c) {
      selected = c;
      lot = c && !c.ready ? { ...make(c), from: -1 } : null;
      sizedAt = NaN;
      if (c?.ready) { const m = byIne.get(c.ine); ask(m, "s", "high"); ask(m, tierFor(340), "high"); } // sharp on arrival
      redraw();
    },
    hover(c) {
      const m = c ? byIne.get(c.ine) ?? null : null;
      if (m === hovered) return;
      hovered = m;
      redraw();
    },
    /** Takes a miniature off the map while the viewer shows it; null puts it back. */
    lift(c) { away = c ? byIne.get(c.ine) : null; draw(); },
    /** Where the picture of this city is on the page right now, or null if it is out of sight. */
    rectOf(c) {
      const m = byIne.get(c.ine), z = map.getZoom(), p = map.project([c.lon, c.lat]);
      if ((z < m.from && c !== selected) || p.x < 0 || p.y < 0 || p.x > W || p.y > H) return null;
      const w = width(m, z, items);
      return { x: p.x - w / 2, y: p.y - w * TOP, width: w };
    },
    /** Zoom at which this city is at least `size` px wide, whatever stands around it. */
    zoomFor(c, size) {
      const m = byIne.get(c.ine);
      for (let z = 7.5; z < 12.5; z += 0.25) if (z >= m.from + 0.35 && width(m, z, items) >= Math.min(size, target(m, z) * 0.98) && target(m, z) >= size * 0.8) return z;
      return 12.5;
    },
    /** City drawn at this point of the map: names first, then the miniature in front. */
    cityAt({ x, y }, slack = 9) {
      for (const [m, b] of labels) if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return m.c;
      for (let i = shown.length - 1; i >= 0; i--) if (within(shown[i], x, y)) return shown[i].c;
      let found = null, d = slack;
      for (const m of dots) { const e = Math.hypot(m.px - x, m.py - y); if (e < d) { d = e; found = m.c; } }
      return found;
    },
    state: () => ({ shown: shown.length, loaded: shown.filter((m) => m === lot || m.pics.s || m.pics.m || m.pics.l).length, dots: dots.length }),
  };
}
