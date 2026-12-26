// The miniatures: HTML images laid over the map. Every city gets its size from its
// neighbours, so close cities share the room instead of hiding each other.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TARGET = [[3.5, 54], [4.5, 78], [5.5, 104], [6.5, 134], [8, 190], [9, 230], [10, 290], [11, 360], [13, 480]];
const BASE = 200, CENTRE = 0.345; // image width at scale 1; slab centre above the image bottom, in widths
const LABEL = '600 100px "Barlow Condensed"';

function wanted(z) {
  const i = TARGET.findIndex((p) => p[0] >= z);
  if (i < 1) return TARGET.at(i).at(1);
  const [[z0, a], [z1, b]] = [TARGET[i - 1], TARGET[i]];
  return a + ((b - a) * (z - z0)) / (z1 - z0);
}

export function createMinis(map, cities, { onReserve }) {
  const layer = document.createElement("div");
  layer.className = "minis";
  const names = layer.cloneNode(); // above every miniature, so none covers a name
  map.getCanvasContainer().append(layer, names);
  const pen = document.createElement("canvas").getContext("2d");

  const make = (c) => {
    const y = Math.sin((c.lat * Math.PI) / 180);
    return { c, x: c.lon / 360, y: -Math.log((1 + y) / (1 - y)) / (4 * Math.PI), weight: clamp(0.72 + 0.28 * Math.log10(c.pop / 1e5), 0.6, 1.1), from: 0 };
  };
  const items = cities.map(make); // most populated first
  const byIne = new Map(items.map((m) => [m.c.ine, m]));
  let lot = null, selected = null, screen = 1, least = 50;

  // Distance between two cities in world widths; a miniature needs less height than width.
  const gap = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y) / 0.66);
  const world = (z) => 512 * 2 ** z;

  function measure() {
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    screen = clamp(Math.min(w / 900, h / 760), 0.7, 1.1);
    least = 58 * clamp(screen, 0.72, 1);
    // Zoom from which a city fits at the least size beside every more populated one.
    // It never depends on the view, so nothing blinks while panning or zooming in.
    items.forEach((m, i) => {
      let near = Infinity;
      for (let j = 0; j < i; j++) near = Math.min(near, gap(m, items[j]));
      m.from = Math.log2(least / (near * 512));
    });
    onReserve(items.map((m) => ({ c: m.c, widths: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((z) => (z >= m.from ? width(m, z, items) : 0)) })));
  }

  const target = (m, z) => (m === lot ? 120 : Math.max(least, wanted(z) * screen * m.weight));
  function width(m, z, others) {
    const mine = target(m, z), scale = world(z);
    let w = mine;
    for (const o of others) {
      if (o === m || z < o.from) continue;
      const room = 2 * gap(m, o) * scale, theirs = target(o, z);
      if (room >= mine + theirs) continue;
      const share = clamp((room * mine) / (mine + theirs), least, Math.max(least, room - least));
      const arrived = clamp((z - o.from) / 0.12, 0, 1); // give way gradually to a newcomer
      w = Math.min(w, mine + (share - mine) * arrived);
    }
    return Math.max(least, w);
  }

  function build(m) {
    const el = document.createElement("div");
    el.className = "mini";
    el.dataset.ine = m.c.ine;
    const pic = document.createElement(m === lot ? "div" : "img");
    if (m === lot) pic.className = "pic plot";
    else Object.assign(pic, { className: "pic", alt: "", draggable: false, src: `img/s/${m.c.ine}.webp` });
    const hit = Object.assign(document.createElement("div"), { className: "hit" });
    const body = Object.assign(document.createElement("div"), { className: "body" });
    const name = Object.assign(document.createElement("span"), { className: "name", textContent: m.c.label });
    body.append(pic, hit);
    name.dataset.ine = m.c.ine;
    el.append(body);
    names.append(name);
    pen.font = LABEL;
    m.text = pen.measureText(m.c.label).width / 100;
    Object.assign(m, { el, pic, body, name, tier: "s" });
    layer.append(el);
  }

  function drop(m) {
    m?.el?.remove(); m?.name?.remove();
    if (m) m.el = null;
  }

  function draw() {
    const z = map.getZoom(), { clientWidth: W, clientHeight: H } = map.getContainer(), margin = 320;
    const all = lot ? [lot, ...items] : items, near = [];
    for (const m of all) {
      const p = map.project([m.c.lon, m.c.lat]);
      m.px = p.x; m.py = p.y;
      m.here = p.x > -margin && p.x < W + margin && p.y > -margin && p.y < H + margin && z > m.from - 1.5;
      if (m.here) near.push(m);
      else drop(m);
    }
    const shown = [];
    for (const m of near) {
      if (!m.el) build(m);
      m.on = z >= m.from || m.c === selected;
      m.w = m.on ? width(m, z, near) : 0;
      m.el.style.transform = `translate3d(${m.px.toFixed(1)}px,${m.py.toFixed(1)}px,0)`;
      m.el.style.zIndex = m.on ? Math.round(m.py) + 1000 : 1; // the southern one stands in front
      m.el.classList.toggle("dot", !m.on);
      m.name.classList.toggle("selected", m.c === selected);
      m.body.style.transform = `scale(${((m.on ? m.w : 40 * screen) / BASE).toFixed(4)})`;
      if (m.on) shown.push(m); else m.name.classList.add("off");
    }
    // Names: the selected city first, then by population, only where they can be read.
    shown.sort((a, b) => (b.c === selected) - (a.c === selected) || b.c.pop - a.c.pop);
    const taken = [];
    for (const m of shown) {
      const size = clamp(9.5 + m.w / 17, 13, 24), half = (m.text * size) / 2 + 3, top = m.py + m.w * 0.3;
      const box = [m.px - half, top, m.px + half, top + size * 1.15];
      const hits = (b) => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3];
      const free = m.c === selected || !(taken.some(hits) || shown.some((o) => o.c.pop > m.c.pop && hits([o.px - o.w * 0.28, o.py - o.w * 0.12, o.px + o.w * 0.28, o.py + o.w * 0.12])));
      m.name.classList.toggle("off", !free);
      m.name.style.transform = `translate(${m.px.toFixed(1)}px,${top.toFixed(1)}px) translateX(-50%)`;
      m.name.style.fontSize = `${size.toFixed(1)}px`;
      if (free) taken.push(box);
    }
    clearTimeout(sharpen.timer);
    sharpen.timer = setTimeout(sharpen, 140);
  }

  // Once the map rests, swap in the image that matches the size on screen.
  function sharpen() {
    for (const m of items) {
      if (!m.el || !m.on) continue;
      const need = m.w * devicePixelRatio, tier = need > 700 ? "l" : need > 340 ? "m" : "s";
      if ("sml".indexOf(tier) <= "sml".indexOf(m.tier)) continue;
      m.tier = tier;
      const { pic } = m, img = new Image();
      img.src = `img/${tier}/${m.c.ine}.webp`;
      img.decode().then(() => { if (m.tier === tier) pic.src = img.src; }, () => {});
    }
  }

  map.on("move", draw);
  map.on("resize", () => { measure(); draw(); });
  document.fonts.load(LABEL).finally(() => {
    for (const m of items) if (m.el) { pen.font = LABEL; m.text = pen.measureText(m.c.label).width / 100; }
    draw();
  });
  measure();
  draw();

  return {
    select(c) {
      drop(lot);
      selected = c;
      lot = c && !c.ready ? { ...make(c), from: -1 } : null;
      draw();
    },
    /** Zoom at which this city is at least `size` px wide, whatever stands around it. */
    zoomFor(c, size) {
      const m = byIne.get(c.ine);
      for (let z = 7.5; z < 12.5; z += 0.25) if (z >= m.from + 0.35 && width(m, z, items) >= Math.min(size, target(m, z) * 0.98) && target(m, z) >= size * 0.8) return z;
      return 12.5;
    },
    cityAt: (el) => el?.closest?.("[data-ine]")?.dataset.ine,
  };
}
