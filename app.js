import * as maplibregl from "./vendor/maplibre-gl.mjs";
import { createMinis } from "./minis.js?v=cd55fb2f";

const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat("es-ES", { useGrouping: "always" });
const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const narrow = matchMedia("(max-width: 720px) and (min-height: 501px)"); // same as style.css
const touch = matchMedia("(hover: none)");

function fail(text) { $("fail").textContent = text; $("fail").hidden = false; }

const load = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });

// --- Data: the miniatures first, the other 8,000 towns while the map is already usable ---
let raw, spain;
const debug = new URLSearchParams(location.search).has("debug"); // shows which model made each miniature
let models = {};
const restFile = load("data/resto.json");
restFile.catch(() => {}); // handled where it is used
try {
  [raw, spain] = await Promise.all([load("data/maquetas.json"), load("data/espana.json")]);
  if (debug) models = await load("data/modelos.json");
} catch (e) {
  fail("No se han podido cargar los datos del mapa. Recarga la página para volver a intentarlo.");
  throw e;
}

const REGIONS = { "Andalucía": "04 11 14 18 21 23 29 41", "Aragón": "22 44 50", "Asturias": "33", "Illes Balears": "07", "Canarias": "35 38", "Cantabria": "39", "Castilla-La Mancha": "02 13 16 19 45", "Castilla y León": "05 09 24 34 37 40 42 47 49", "Catalunya": "08 17 25 43", "Ceuta": "51", "Comunitat Valenciana": "03 12 46", "Extremadura": "06 10", "Galicia": "15 27 32 36", "La Rioja": "26", "Madrid": "28", "Melilla": "52", "Murcia": "30", "Navarra": "31", "País Vasco": "01 20 48" };
const regionOf = (c) => Object.keys(REGIONS).find((r) => REGIONS[r].includes(c.ine.slice(0, 2)));

// What people call them; the full name shows once the city is selected.
const SHORT = { "Conil de la Frontera": "Conil", "Las Palmas de Gran Canaria": "Las Palmas", "Santa Cruz de Tenerife": "Santa Cruz", "Santiago de Compostela": "Santiago", "Jerez de la Frontera": "Jerez", "Castellón de la Plana": "Castellón", "L'Hospitalet de Llobregat": "L'Hospitalet", "Talavera de la Reina": "Talavera" };
const last = (c) => (c.wiki.replace(/_/g, " ").replace(/ \(.*\)$/, "")); // usual name, from Wikipedia
function city([ine, name, prov, pop, lat, lon, wiki, rank, sights, made]) {
  const c = { ine, name, label: name, prov: raw.provincias[prov], pop, lat, lon, wiki: wiki || name.replace(/ /g, "_"), rank, sights, ready: !!sights, file: `${ine}.webp${made ? `?v=${made}` : ""}` };
  // Double official names get the short, usual one on the map; the panel shows the full name.
  if (name.includes("/")) c.label = name.split("/").find((part) => fold(part) === fold(last(c))) ?? name;
  c.short = SHORT[c.label] ?? c.label;
  return c;
}
const keysOf = (c) => (c.keys ??= [...new Set([fold(c.name), ...c.name.split("/").map(fold), fold(last(c))])]);

const ready = raw.maquetas.map(city);
const byIne = new Map(ready.map((c) => [c.ine, c]));
let cities = ready; // every town, most populated first, once `everyone` is done

const collection = (list) => ({
  type: "FeatureCollection",
  features: list.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] }, properties: { ine: c.ine, name: c.name, pop: c.pop } })),
});

const only = (capa) => ["==", ["get", "capa"], capa];
const COLOR = { backdrop: "#1a66d2", land: "#f5f7fa", line: "#c9d2de", water: "#8fc1f7", wood: "#dcebd4", road: "#d3dae4", edge1: "#c3d0e2", edge2: "#93a9c9" };
const fadeEdge = ["interpolate", ["linear"], ["zoom"], 7.4, 1, 8.2, 0];

const style = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    spain: { type: "geojson", data: spain, attribution: `Límites: <a href="https://www.ign.es/" target="_blank" rel="noopener">© Instituto Geográfico Nacional</a> (CC BY 4.0) · Población: INE · Maquetas generadas con IA` },
    osm: { type: "vector", url: "https://tiles.openfreemap.org/planet", maxzoom: 10 }, // rivers and main roads need no finer tiles
    pending: { type: "geojson", data: collection([]) },
    reserved: { type: "geojson", data: collection([]) },
  },
  layers: [
    { id: "backdrop", type: "background", paint: { "background-color": COLOR.backdrop } },
    { id: "edge2", type: "fill", source: "spain", maxzoom: 8.2, filter: only("canto2"), paint: { "fill-color": COLOR.edge2, "fill-opacity": fadeEdge } },
    { id: "edge1", type: "fill", source: "spain", maxzoom: 8.2, filter: only("canto1"), paint: { "fill-color": COLOR.edge1, "fill-opacity": fadeEdge } },
    { id: "land", type: "fill", source: "spain", filter: only("tierra"), paint: { "fill-color": COLOR.land } },
    { id: "wood", type: "fill", source: "osm", "source-layer": "landcover", minzoom: 9, filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": COLOR.wood, "fill-antialias": false, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0, 10, 1] } },
    { id: "river", type: "line", source: "osm", "source-layer": "waterway", minzoom: 7.5, filter: ["==", ["get", "class"], "river"], paint: { "line-color": COLOR.water, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.8, 12, 3] } },
    { id: "water", type: "fill", source: "osm", "source-layer": "water", minzoom: 7.5, filter: ["!=", ["get", "class"], "ocean"], paint: { "fill-color": COLOR.water } },
    { id: "ocean", type: "fill", source: "osm", "source-layer": "water", minzoom: 9, filter: ["==", ["get", "class"], "ocean"], paint: { "fill-color": COLOR.backdrop } },
    { id: "road", type: "line", source: "osm", "source-layer": "transportation", minzoom: 8, filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]], paint: { "line-color": COLOR.road, "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 8, 0.8, 13, 5] } },
    { id: "provinces", type: "line", source: "spain", filter: only("provincias"), paint: { "line-color": COLOR.line, "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.5, 9, 1.5] } },
    {
      id: "pending", type: "symbol", source: "pending", minzoom: 5,
      filter: [">=", ["get", "pop"], ["step", ["zoom"], 150000, 6, 70000, 7, 30000, 8, 12000, 9, 4000, 10, 800, 11, 0]],
      layout: {
        "icon-image": "lot", "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 10, 1],
        "symbol-sort-key": ["-", 0, ["get", "pop"]],
        "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 5, 11, 10, 13], "text-padding": 9,
        "text-anchor": "top", "text-offset": [0, 0.6], "text-max-width": 8,
      },
      paint: { "text-color": "#5a6880", "text-halo-color": COLOR.land, "text-halo-width": 1.5 },
    },
    { // Invisible: keeps the names above from being written under the miniatures of minis.js.
      id: "reserved", type: "symbol", source: "reserved",
      layout: {
        "icon-image": "blank", "icon-allow-overlap": true, "icon-padding": 0,
        "icon-size": ["interpolate", ["linear"], ["zoom"], ...[4, 5, 6, 7, 8, 9, 10, 11, 12, 13].flatMap((z) => [z, ["get", `z${z}`]])],
      },
    },
  ],
};

const HOME = [[-9.5, 35.2], [4.4, 43.9]];
const CANARIAS = [[-18.3, 27.3], [-13.2, 29.5]];
const box = (el) => el.getBoundingClientRect();
// Room that the search box, the buttons and the city panel leave free, measured on screen.
function freeRoom() {
  const top = box($("top")), tools = box($("tools")), panel = $("panel").hidden ? null : box($("panel"));
  if (narrow.matches) return { top: (panel ? top : tools).bottom + 8, bottom: innerHeight - (panel ?? box($("title"))).top + 8, left: 0, right: 0 };
  const side = panel || innerWidth / innerHeight > 1.25;
  return { top: side ? tools.bottom : Math.max(top.bottom, tools.bottom), bottom: side ? 66 : panel ? 24 : innerHeight - box($("title")).top, left: side ? (panel ?? top).right * (panel ? 1 : 0.92) : 0, right: 0 };
}
const framing = (room) => ({ top: room.top + 18, bottom: room.bottom + 18, left: room.left + 14, right: room.right + 14 });
// The whole of Spain sits a little high on tall phones; the Canary Islands use the sea the title leaves free.
function framingOf(bounds) {
  const tools = box($("tools"));
  if (bounds === CANARIAS) return narrow.matches ? framing({ top: tools.bottom, bottom: innerHeight - box($("strip")).top, left: 0, right: 0 }) : { top: tools.bottom + 24, bottom: 48, left: 72, right: 72 };
  const room = framing(freeRoom());
  if (narrow.matches && innerHeight > 700) room.bottom += 48;
  return room;
}

let map;
try {
  map = new maplibregl.Map({
    container: "map", style, bounds: HOME, fitBoundsOptions: { padding: framingOf(HOME) },
    minZoom: 3.5, maxZoom: 13, maxBounds: [[-30, 20], [16, 50]], dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: false, renderWorldCopies: false, fadeDuration: 120, pixelRatio: Math.min(devicePixelRatio || 1, 2),
    locale: { "NavigationControl.ZoomIn": "Acercar", "NavigationControl.ZoomOut": "Alejar", "AttributionControl.ToggleAttribution": "Créditos" },
  });
} catch (e) {
  fail("Este navegador no puede mostrar el mapa porque no tiene WebGL activo.");
  throw e;
}
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.scrollZoom.setWheelZoomRate(1 / 320);
map.scrollZoom.setZoomRate(1 / 75);
map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

function lot() {
  const c = Object.assign(document.createElement("canvas"), { width: 40, height: 28 });
  const g = c.getContext("2d");
  const poly = (fill, ...p) => { g.fillStyle = fill; g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.fill(); };
  poly("#a9b8cd", [2, 11], [20, 21], [20, 27], [2, 17]);
  poly("#8295b0", [38, 11], [20, 21], [20, 27], [38, 17]);
  poly("#dfe6ef", [20, 1], [38, 11], [20, 21], [2, 11]);
  return g.getImageData(0, 0, 40, 28);
}
map.setMissingStyleImageResolver(async (id) => {
  if (id === "lot") map.addImage("lot", lot(), { pixelRatio: 2 });
  if (id === "blank") map.addImage("blank", { width: 100, height: 76, data: new Uint8Array(100 * 76 * 4) });
});

// The credits show for a moment on large screens and then fold behind their (i) button.
const foldCredits = () => document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");

const ENGINE = { codex: "Codex", gemini: "Gemini", magnific: "Muse" };
const ENGINE_COLOR = { codex: "#8a4b00", gemini: "#0b6b45", magnific: "#8a2a86" };

let reserved = collection([]), loaded = false;
const reserve = () => { if (loaded) map.getSource("reserved").setData(reserved); };
const minis = createMinis(map, ready, {
  badge: (c) => ENGINE_COLOR[models[c.ine]?.[0]],
  onReserve(list) {
    reserved = collection(list.map((r) => r.c));
    // MapLibre books the size of the next zoom level, so ask for less than is drawn.
    list.forEach((r, i) => r.widths.forEach((w, k) => { reserved.features[i].properties[`z${k + 4}`] = +(w * 0.0072).toFixed(3); }));
    reserve();
  },
});
const onMap = new Promise((done) => map.once("load", done)).then(() => {
  loaded = true;
  reserve();
  if (innerWidth <= 1000 || innerHeight <= 500) foldCredits(); else setTimeout(foldCredits, 6000);
});

const everyone = restFile.then((rows) => {
  const rest = rows.map(city), taken = new Set(ready.map((c) => c.rank));
  let rank = 0;
  for (const c of rest) { do rank++; while (taken.has(rank)); c.rank = rank; byIne.set(c.ine, c); }
  cities = [...ready, ...rest].sort((a, b) => a.rank - b.rank);
  onMap.then(() => map.getSource("pending").setData(collection(rest)));
  if (!list.hidden) render();
}).catch(() => fail("No se han podido cargar los pueblos sin maqueta. Las maquetas sí funcionan."));

const thumb = (c) => `<img src="img/s/${c.file}" alt="" width="320" height="269" loading="lazy" decoding="async">`;

// --- Selecting a city ---------------------------------------------------------------
let selected = null, place = HOME; // `place`: region on screen until the user moves the map
const slug = (c) => `#/${c.ine}/${fold(c.name).replace(/ /g, "-")}`;
const people = (c) => `${fmt.format(c.pop)} habitantes`;
const where = (c) => { const r = regionOf(c); return [c.prov, r].filter((t, i, a) => t && t !== c.name && a.indexOf(t) === i).map(esc).join(", "); };

function nearest(c) { // the three closest miniatures and their distance in a straight line
  const r = Math.PI / 180, km = (o) => 12742 * Math.asin(Math.sqrt(Math.sin(((o.lat - c.lat) * r) / 2) ** 2 + Math.cos(c.lat * r) * Math.cos(o.lat * r) * Math.sin(((o.lon - c.lon) * r) / 2) ** 2));
  return ready.filter((o) => o !== c).map((o) => [o, Math.max(1, Math.round(km(o)))]).sort((a, b) => a[1] - b[1]).slice(0, 3);
}
const step = (c, by) => ready[(ready.indexOf(c) + by + ready.length) % ready.length];

// Longer trips take longer, up to two seconds. (MapLibre own `maxDuration` jumps instead of hurrying.)
function flight(center, zoom) {
  const from = map.getCenter(), km = from.distanceTo(maplibregl.LngLat.convert(center)) / 1000;
  return { curve: 1.3, duration: Math.min(2000, 750 + 130 * Math.abs(zoom - map.getZoom()) + 1.1 * km) };
}
// Puts the city in the middle of the free room, close enough to enjoy its miniature.
function focusOn(c, animate = true) {
  const padding = freeRoom();
  const size = Math.min(420, (innerWidth - padding.left - padding.right) * 0.8, (innerHeight - padding.top - padding.bottom) * 0.95);
  const view = { center: [c.lon, c.lat], zoom: c.ready ? minis.zoomFor(c, size) : 9.6, padding };
  if (animate) map.flyTo({ ...view, ...flight(view.center, view.zoom) }); else map.jumpTo(view);
}

const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function select(c, { fly = true, push = true } = {}) {
  selected = c;
  moved = false;
  place = null;
  foldCredits();
  const panel = $("panel");
  panel.innerHTML = `
    <div class="panel-bar">
      ${c.ready ? `<button type="button" data-step="-1" aria-label="Anterior: ${esc(step(c, -1).name)}">${icon("left")}</button>
      <button type="button" data-step="1" aria-label="Siguiente: ${esc(step(c, 1).name)}">${icon("right")}</button>` : ""}
      <span>${c.ready ? "" : "Sin maqueta todavía"}</span>
      <button type="button" class="close" aria-label="Cerrar ficha">${icon("close")}</button>
    </div>
    <div class="sign${c.ready ? "" : " plain"}"><h2>${esc(c.name)}</h2>${where(c) ? `<p>${where(c)}</p>` : ""}</div>
    <p class="people"><b>${fmt.format(c.pop)}</b> habitantes, ${fmt.format(c.rank)}.º de España</p>
    ${c.ready
      ? (c.sights.length ? `<p class="sights">${esc(new Intl.ListFormat("es").format(c.sights))}.</p>` : "")
      : `<p class="sights">Las maquetas se hacen por orden de población.</p>`}
    ${models[c.ine] ? `<p class="model"><b style="background:${ENGINE_COLOR[models[c.ine][0]]}">${ENGINE[models[c.ine][0]]}</b> ${esc(modelText(c))}</p>` : ""}
    <div class="panel-actions">
      ${c.ready ? `<button type="button" class="open">Ver en grande</button>` : ""}
      <button type="button" class="share">${icon("share")}Compartir</button>
      <a href="https://es.wikipedia.org/wiki/${encodeURIComponent(c.wiki)}" target="_blank" rel="noopener">Wikipedia</a>
    </div>
    <div class="near" role="group" aria-label="Maquetas cercanas, en línea recta">${nearest(c).map(([o, km]) => `<button type="button" data-ine="${o.ine}">${thumb(o)}<span>${esc(o.label)}</span><b>${fmt.format(km)} km</b></button>`).join("")}</div>`;
  panel.hidden = false;
  panel.scrollTop = 0;
  document.body.classList.add("has-panel");
  minis.select(c);
  document.title = `${c.name} · Espaniatura`;
  if (push && location.hash !== slug(c)) history.pushState(null, "", slug(c));
  if (fly) focusOn(c);
}

function deselect({ push = true } = {}) {
  if (!selected && $("panel").hidden) return;
  selected = null;
  minis.select(null);
  $("panel").hidden = true;
  document.body.classList.remove("has-panel");
  document.title = "Espaniatura";
  if (push && location.hash) history.pushState(null, "", location.pathname + location.search);
}

function goTo(bounds, animate = true) {
  deselect();
  place = bounds;
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  const view = map.cameraForBounds(bounds, { padding: framingOf(bounds) });
  if (animate) map.flyTo({ ...view, ...flight(view.center, view.zoom) }); else map.jumpTo(view);
}
// Turning the phone or resizing the window keeps in view what was being looked at.
let moved = false;
map.on("movestart", (e) => { if (e.originalEvent) { place = null; moved = true; } });
map.on("resize", () => {
  if (selected && !moved) focusOn(selected, false);
  else if (place) { const p = place; goTo(p, false); }
});
map.on("moveend", () => {
  const west = map.getCenter().lng < -12.5;
  if (west !== ($("canarias").getAttribute("aria-pressed") === "true")) fillStrip(west);
  $("home").setAttribute("aria-pressed", !west);
  $("canarias").setAttribute("aria-pressed", west);
});

// The title lives on the sea: it leaves as soon as the map comes closer.
const nearby = () => document.body.classList.toggle("close-up", map.getZoom() > startZoom + 0.35);
let startZoom = map.getZoom();
map.on("zoom", nearby);
map.on("resize", () => { if (place) startZoom = map.getZoom(); nearby(); });

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("on"), 2200);
}
// --- Sharing: a card with the picture, and the link ----------------------------------
// Each city with a miniature has a page of its own, because link previews ignore what follows the #.
const sharer = $("sharer"), W = 1080, H = 1350;
let sharing = null; // { c, url, text, file } of the open card

const picture = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
function wrap(g, text, size, width) { // lines of the name at that size, or null if a word does not fit
  g.font = `800 ${size}px Overpass`;
  const lines = [];
  for (const word of text.split(" ")) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && g.measureText(longer).width <= width) lines[lines.length - 1] = longer; else lines.push(word);
    if (g.measureText(lines.at(-1)).width > width) return null;
  }
  return lines;
}
async function drawCard(c) {
  const [img] = await Promise.all([picture(c ? `img/l/${c.file}` : "compartir.jpg"), document.fonts.load("800 100px Overpass"), document.fonts.load("600 40px Overpass")]);
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = canvas.getContext("2d");
  g.fillStyle = COLOR.backdrop; g.fillRect(0, 0, W, H);
  g.fillStyle = g.strokeStyle = "#fff"; g.textBaseline = "alphabetic";
  let y = 0;
  if (c) {
    let size = 190, lines;
    do lines = wrap(g, c.label, size, 900); while ((!lines || lines.length > 3 || lines.length * size * 0.94 > 350) && (size -= 4) > 50);
    g.letterSpacing = `${-0.03 * size}px`;
    y = 84;
    for (const line of lines ?? [c.label]) { y += size * 0.94; g.fillText(line, 84, y - size * 0.1, 912); }
    g.letterSpacing = "0px";
    g.font = "600 42px Overpass";
    g.fillText([c.prov, regionOf(c)].find((t) => t && t !== c.label && t !== c.name) ?? "España", 88, y + 48);
    const w = 1010, h = (w * img.naturalHeight) / img.naturalWidth;
    g.drawImage(img, (W - w) / 2, 1196 - h, w, h);
  } else {
    g.font = "800 172px Overpass"; g.letterSpacing = "-6px"; g.fillText("Espaniatura", 78, 250, 924); g.letterSpacing = "0px";
    g.font = "600 46px Overpass"; g.fillText("España convertida en maquetas", 86, 330);
    g.drawImage(img, 365, 0, 835, 630, 50, 420, 980, 739); // the map, without the title at its left
    g.save(); g.fillStyle = COLOR.backdrop; g.fillRect(50, 930, 76, 116); g.restore(); // its last letters
  }
  g.font = "800 46px Overpass"; if (c) g.fillText("Espaniatura", 84, 1276);
  g.font = "600 34px Overpass"; g.textAlign = c ? "right" : "left"; g.fillText("chapiware.com/espaniatura", c ? W - 84 : 84, 1274);
  g.lineWidth = 7; g.beginPath(); g.roundRect(30, 30, W - 60, H - 60, 44); g.stroke(); // the rim of a road sign
  return canvas;
}
const toBlob = (canvas, type) => new Promise((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error("no image"))), type, 0.92));

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers, or no permission */ }
  const t = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
  t.style.cssText = "position:fixed;top:0;opacity:0";
  (sharer.open ? sharer : document.body).append(t);
  t.select();
  const ok = document.execCommand("copy");
  t.remove();
  return ok;
}
let saidTimer;
function say(text) { // inside the dialog: anything outside is hidden behind it
  $("s-said").textContent = text;
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => { $("s-said").textContent = ""; }, 4000);
}

async function share(c) {
  const here = location.href.split(/[?#]/)[0].replace(/index\.html$/, "");
  const url = !c ? here : c.ready ? new URL(`${fold(c.label).replace(/ /g, "-")}/`, here).href : here + slug(c);
  const text = c ? `${c.label} en miniatura` : "España convertida en maquetas. ¿Está tu ciudad?";
  if (c && !c.ready) { // no picture to show yet
    if (touch.matches && navigator.share) navigator.share({ title: c.label, url }).catch(() => {});
    else if (await copy(url)) toast("Enlace copiado"); else prompt("Copia el enlace:", url);
    return;
  }
  const now = sharing = { c, url, text };
  $("s-title").textContent = c ? `Comparte ${c.label}` : "Comparte Espaniatura";
  $("s-url").value = url.replace(/^https?:\/\/(www\.)?/, "");
  $("s-whatsapp").href = `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
  $("s-x").href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  $("s-said").textContent = "";
  $("s-card").removeAttribute("src");
  $("s-card").alt = c ? `Tarjeta con la maqueta de ${c.name}` : "Tarjeta con el mapa de España";
  sharer.classList.add("drawing");
  const send = touch.matches && !!navigator.share;
  $("s-send").hidden = !send;
  $("s-copy").hidden = send || !window.ClipboardItem || !navigator.clipboard?.write;
  for (const id of ["s-send", "s-copy", "s-save"]) $(id).disabled = true;
  sharer.showModal();
  try {
    const canvas = await drawCard(c), blob = await toBlob(canvas, "image/jpeg");
    if (sharing !== now) return;
    now.canvas = canvas;
    now.file = new File([blob], `${c ? fold(c.label).replace(/ /g, "-") : "mapa"}-espaniatura.jpg`, { type: "image/jpeg" });
    now.src = URL.createObjectURL(blob);
    $("s-card").src = now.src;
    for (const id of ["s-send", "s-copy", "s-save"]) $(id).disabled = false;
  } catch {
    if (sharing !== now) return;
    $("s-send").disabled = false; // the link can still go
    say("No se ha podido crear la imagen, pero el enlace sí funciona.");
  }
  sharer.classList.remove("drawing");
}
$("s-send").onclick = async () => {
  const { file, text, url } = sharing;
  // With a picture, many apps drop the separate address: it travels in the text.
  const data = file && navigator.canShare?.({ files: [file] }) ? { files: [file], text: `${text}\n${url}` } : { title: text, text, url };
  try { await navigator.share(data); } catch (e) { if (e.name !== "AbortError") say("No se ha podido abrir el menú. Guarda la imagen o copia el enlace."); }
};
$("s-copy").onclick = async () => {
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": toBlob(sharing.canvas, "image/png") })]); say("Imagen copiada. Pégala donde quieras."); } // a promise: Safari wants the call at once
  catch { say("Este navegador no deja copiar la imagen. Descárgala."); }
};
$("s-save").onclick = () => { Object.assign(document.createElement("a"), { href: sharing.src, download: sharing.file.name }).click(); say("Imagen descargada."); };
$("s-link").onclick = async () => { if (await copy(sharing.url)) say("Enlace copiado."); else { $("s-url").select(); say("Copia el enlace seleccionado."); } };
$("s-url").onfocus = () => $("s-url").select();
$("s-close").onclick = () => sharer.close();
sharer.onclick = (e) => { if (e.target === sharer) sharer.close(); };
sharer.onclose = () => { const old = sharing?.src; sharing = null; if (old) setTimeout(() => URL.revokeObjectURL(old), 60000); };
$("share-map").onclick = () => share();

$("panel").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !selected) return;
  if (b.classList.contains("close")) { deselect(); map.getCanvas().focus({ preventScroll: true }); }
  else if (b.classList.contains("open")) openViewer(selected);
  else if (b.classList.contains("share")) share(selected);
  else if (b.dataset.step) { const by = b.dataset.step; select(step(selected, +by)); $("panel").querySelector(`[data-step="${by}"]`).focus(); }
  else select(byIne.get(b.dataset.ine));
});

// Horizontal or downward swipes, for the phone.
function onSwipe(el, act, when = () => true) {
  let from = null;
  el.addEventListener("touchstart", (e) => { from = e.touches.length === 1 && when() ? e.touches[0] : null; }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (!from) return;
    const x = e.changedTouches[0].clientX - from.clientX, y = e.changedTouches[0].clientY - from.clientY;
    from = null;
    if (Math.abs(x) > 50 && Math.abs(x) > 2 * Math.abs(y)) act(x < 0 ? "left" : "right");
    else if (y > 60 && y > 2 * Math.abs(x)) act("down");
  }, { passive: true });
}
onSwipe($("panel"), (way) => {
  if (way === "down") deselect();
  else if (selected?.ready) select(step(selected, way === "left" ? 1 : -1));
}, () => narrow.matches && $("panel").scrollTop === 0);

// --- Viewer: one miniature, as large as the screen allows ---------------------------
// It takes off from its place on the map and lands there again when closed.
const viewer = $("viewer"), photo = $("viewer-img");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let viewed = null, closing = false, flights = [];

function fillViewer(c) { // puts the city in the viewer; done when there is a picture to look at
  viewed = c;
  photo.src = `img/m/${c.file}`; // usually loaded already
  photo.alt = `Maqueta de ${c.name}: ${c.sights.join(", ")}`;
  $("viewer-name").textContent = models[c.ine] ? `${c.name} (${ENGINE[models[c.ine][0]]})` : c.name;
  $("viewer-sights").textContent = new Intl.ListFormat("es").format(c.sights);
  for (const by of [1, -1]) new Image().src = `img/m/${step(c, by).file}`;
  return Promise.race([photo.decode().catch(() => {}), new Promise((r) => setTimeout(r, 500))]);
}
function sharpen(c) { // the large picture, once nothing moves
  const big = new Image();
  big.src = `img/l/${c.file}`;
  big.decode().then(() => { if (viewed === c && !closing) photo.src = big.src; }, () => {});
}
function play(el, frames, options) {
  const a = el.animate(frames, { fill: "both", ...options, ...(calm.matches ? { duration: 120, delay: 0 } : {}) });
  flights.push(a);
  return a.finished.catch(() => {});
}
function stopFlights() { flights.forEach((a) => a.cancel()); flights = []; }

// Transform that lays the picture of the viewer exactly over its miniature on the map.
function onTheMap(c) {
  const from = calm.matches ? null : minis.rectOf(c);
  if (!from) return { transform: calm.matches ? "none" : "scale(.86)", transformOrigin: "50% 50%", opacity: 0 };
  const css = getComputedStyle(photo), left = parseFloat(css.paddingLeft), top = parseFloat(css.paddingTop);
  const w = photo.clientWidth - left * 2, h = photo.clientHeight - top, shown = Math.min(w, (h * 1024) / 860); // object-fit: contain
  const x = left + (w - shown) / 2, y = top + (h - (shown * 860) / 1024) / 2, k = from.width / shown, at = box(viewer);
  return { transform: `translate(${from.x - at.left - photo.offsetLeft - x * k}px, ${from.y - at.top - photo.offsetTop - y * k}px) scale(${k})`, transformOrigin: "0 0", opacity: 1 };
}
const SEA = ["rgb(26 102 210 / 0)", "rgb(26 102 210 / 1)"]; // --blue
const around = () => [viewer.querySelector(".caption"), ...viewer.querySelectorAll("button")];

async function openViewer(c) {
  if (viewer.open) return;
  stopFlights();
  closing = false;
  viewer.classList.add("waiting"); // nothing to see until the picture is ready
  viewer.showModal();
  await fillViewer(c);
  if (!viewer.open || viewed !== c || closing) return;
  const start = onTheMap(c);
  viewer.classList.remove("waiting");
  minis.lift(c);
  play(viewer, { backgroundColor: SEA }, { duration: 380, easing: "ease-out" });
  for (const el of around()) play(el, [{ opacity: 0, translate: "0 14px" }, { opacity: 1, translate: "0 0" }], { duration: 300, delay: 260, easing: "ease-out" });
  await play(photo, [start, { transform: "none", transformOrigin: start.transformOrigin, opacity: 1 }], { duration: 620, easing: "cubic-bezier(.3, 1.12, .4, 1)" });
  if (viewed === c && !closing) sharpen(c);
}

async function closeViewer() {
  if (!viewer.open || closing) return;
  closing = true;
  const c = viewed;
  if (c !== selected) { select(c, { fly: false }); focusOn(c, false); } // the sea hides the jump
  stopFlights();
  viewer.classList.remove("waiting");
  minis.lift(c);
  for (const el of around()) play(el, { opacity: [1, 0] }, { duration: 120 });
  play(viewer, { backgroundColor: [...SEA].reverse() }, { duration: 340, delay: 60, easing: "ease-in-out" });
  await play(photo, [{ transform: "none", transformOrigin: onTheMap(c).transformOrigin, opacity: 1 }, onTheMap(c)], { duration: 420, easing: "cubic-bezier(.5, 0, .2, 1)" });
  minis.lift(null);
  viewer.close();
  stopFlights();
  viewed = null;
}

async function turn(by) {
  if (closing || !viewed) return;
  const c = step(viewed, by), side = (n) => (calm.matches ? "0 0" : `${n * 22}vw 0`);
  stopFlights();
  viewed = c;
  await play(photo, [{ translate: "0 0", opacity: 1 }, { translate: side(-by), opacity: 0 }], { duration: 130, easing: "ease-in" });
  if (viewed !== c || closing) return;
  await fillViewer(c);
  if (viewed !== c || closing) return;
  stopFlights();
  await play(photo, [{ translate: side(by), opacity: 0 }, { translate: "0 0", opacity: 1 }], { duration: 320, easing: "cubic-bezier(.2, .8, .3, 1)" });
  if (viewed === c && !closing) sharpen(c);
}
$("viewer-prev").onclick = () => turn(-1);
$("viewer-next").onclick = () => turn(1);
$("viewer-share").onclick = () => { if (viewed) share(viewed); };
$("viewer-close").onclick = closeViewer;
viewer.onclick = (e) => { if (e.target === viewer) closeViewer(); };
viewer.onkeydown = (e) => { if (e.key === "ArrowLeft") turn(-1); if (e.key === "ArrowRight") turn(1); if (e.key === "Escape") { e.preventDefault(); closeViewer(); } };
viewer.oncancel = (e) => { e.preventDefault(); closeViewer(); };
viewer.onclose = () => { minis.lift(null); }; // also if the browser closes it on its own
onSwipe(viewer, (way) => { if (way === "down") closeViewer(); else turn(way === "left" ? 1 : -1); });

// --- Gallery: every miniature, by region --------------------------------------------
const inRegion = (r) => ready.filter((c) => !r || (r.startsWith("modelo:") ? models[c.ine]?.[0] === r.slice(7) : regionOf(c) === r));
let region = "", az = false;
function fillGallery() {
  const some = inRegion(region);
  if (az) some.sort((a, b) => a.label.localeCompare(b.label, "es"));
  $("g-regions").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.region === region));
  $("g-sort").setAttribute("aria-pressed", az);
  $("g-list").innerHTML = some.map((c) => `<li><button type="button" data-ine="${c.ine}">${thumb(c)}<b>${esc(c.label)}</b><small>${people(c)}</small></button></li>`).join("");
  $("g-list").scrollTop = 0;
}
function openGallery() {
  if (!$("g-regions").children.length) {
    const chips = [["", "Toda España"], ...Object.keys(REGIONS).map((r) => [r, r]), ...(debug ? Object.keys(ENGINE).map((e) => [`modelo:${e}`, ENGINE[e]]) : [])];
    $("g-regions").innerHTML = chips.map(([r, text]) => [r, text, inRegion(r).length]).filter(([, , n]) => n)
      .map(([r, text, n]) => `<button type="button" data-region="${esc(r)}">${esc(text)} <small>${n}</small></button>`).join("");
    fillGallery();
  }
  $("gallery").showModal();
}
$("g-regions").onclick = (e) => { const b = e.target.closest("button"); if (b) { region = b.dataset.region; fillGallery(); } };
$("g-sort").onclick = () => { az = !az; fillGallery(); };
$("g-close").onclick = () => $("gallery").close();
$("gallery").onclick = (e) => {
  if (e.target === $("gallery")) $("gallery").close();
  const b = e.target.closest("[data-ine]");
  if (b) { $("gallery").close(); select(byIne.get(b.dataset.ine)); }
};
$("all").onclick = openGallery;
const modelText = (c) => { const [, image, agent, day] = models[c.ine]; return `${image}, con ${agent}. ${day.split("-").reverse().join("/")}`; };

// --- Pointer on the map -------------------------------------------------------------
const pendingAt = (point) => (loaded ? byIne.get(map.queryRenderedFeatures(point, { layers: ["pending"] })[0]?.properties.ine) : null);
map.on("click", (e) => {
  const c = minis.cityAt(e.point, touch.matches ? 22 : 10) ?? pendingAt(e.point);
  if (!c) return;
  if (c === selected && c.ready) openViewer(c); else select(c);
});
let over = null;
map.on("mousemove", (e) => { // at most once per frame
  if (touch.matches) return;
  const first = !over;
  over = e.point;
  if (first) requestAnimationFrame(() => {
    const at = over; over = null;
    if (!at || map.isMoving()) return;
    const c = minis.cityAt(at);
    minis.hover(c);
    map.getCanvas().style.cursor = c || pendingAt(at) ? "pointer" : "";
  });
});
map.on("mouseout", () => minis.hover(null));
map.on("movestart", () => minis.hover(null));

function fillStrip(islands) { // the most populated first, or the Canary Islands when they are on screen
  const here = (c) => regionOf(c) === "Canarias";
  $("strip-list").innerHTML = (islands ? [...ready.filter(here), ...ready.filter((c) => !here(c))] : ready).slice(0, 40).map((c) => `<li><button type="button" data-ine="${c.ine}">${thumb(c)}<span>${esc(c.short)}</span></button></li>`).join("");
  $("strip-list").scrollLeft = 0;
}
fillStrip(false);
$("strip-list").onclick = (e) => { const b = e.target.closest("button"); if (b) select(byIne.get(b.dataset.ine)); };
$("home").onclick = () => goTo(HOME);
$("canarias").onclick = () => goTo(CANARIAS);
$("random").onclick = () => {
  const pool = ready.filter((c) => c !== selected);
  select(pool[Math.floor(Math.random() * pool.length)]);
};

// --- Search -------------------------------------------------------------------------
const input = $("q"), list = $("results");
let hits = [], active = -1;

const RECENT = "recientes";
function recent() { try { return (JSON.parse(localStorage.getItem(RECENT)) ?? []).map((i) => byIne.get(i)).filter(Boolean); } catch { return []; } }
function remember(c) { try { localStorage.setItem(RECENT, JSON.stringify([c, ...recent().filter((o) => o !== c)].slice(0, 5).map((o) => o.ine))); } catch { /* private window */ } }

const LITTLE = new Set("de del la el los las y i".split(" "));
const ABBREVIATED = { sta: "santa", sto: "santo", s: "san", vva: "villanueva" };
// Letters that sound the same in Spanish, for misspelt names.
const sound = (s) => s.replace(/ /g, "").replace(/ch/g, "#").replace(/h/g, "").replace(/#/g, "ch").replace(/ll/g, "y").replace(/v/g, "b").replace(/c(?=[ei])/g, "z").replace(/qu(?=[ei])|c(?!h)/g, "k").replace(/g(?=[ei])/g, "j").replace(/(.)\1/g, "$1");
function typos(q, k, most) { // letters to change so that `k` starts with `q`; gives up after `most`
  let row = Array.from({ length: k.length + 1 }, (_, i) => i);
  for (let i = 1; i <= q.length; i++) {
    const next = [i];
    for (let j = 1; j <= k.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (q[i - 1] !== k[j - 1]));
    row = next;
    if (Math.min(...row) > most) return 9;
  }
  return Math.min(...row);
}
function find(q) {
  const best = (score, top) => cities.map((c) => [score(c), c]).filter(([s]) => s < top).sort((a, b) => a[0] - b[0]).slice(0, 8).map(([, c]) => c);
  // `cities` is already sorted by population and sort() is stable.
  const all = q.split(" ").map((w, i, a) => (a.length > 1 && ABBREVIATED[w]) || w), some = all.filter((w) => !LITTLE.has(w)), words = some.length ? some : all;
  const joined = q.replace(/ /g, "");
  const found = best((c) => {
    const s = Math.min(...keysOf(c).map((k) => (k === q ? 0 : k.startsWith(q) ? 1 : ` ${k}`.includes(` ${q}`) ? 2 : k.includes(q) ? 4 : 9)));
    if (s < 3) return s;
    // Any order, small words left out, province or region added: "santiago compostela", "palmera cordoba".
    c.names ??= ` ${keysOf(c).join(" ")}`;
    c.places ??= `${c.names} ${fold(`${c.prov} ${regionOf(c)}`)}`;
    if (words.every((w) => c.names.includes(` ${w}`))) return 3;
    if (s === 4) return 4;
    if (words.every((w) => c.places.includes(` ${w}`))) return 5;
    return joined.length > 3 && keysOf(c).some((k) => k.replace(/ /g, "").startsWith(joined)) ? 6 : 9;
  }, 9);
  if (found.length || cities === ready || joined.length < 4) return found;
  const heard = sound(q), most = heard.length < 8 ? 1 : 2;
  return best((c) => Math.min(...(c.sounds ??= keysOf(c).map(sound)).map((k) => typos(heard, k.slice(0, heard.length + most), most))), most + 1);
}
function mark(i) {
  active = i;
  const options = list.querySelectorAll("[role=option]");
  options.forEach((li, k) => li.setAttribute("aria-selected", k === i));
  if (i >= 0) { input.setAttribute("aria-activedescendant", `r${i}`); options[i].scrollIntoView({ block: "nearest" }); }
  else input.removeAttribute("aria-activedescendant");
}
function show(open) { list.hidden = !open; input.setAttribute("aria-expanded", open); }
function render() {
  const q = fold(input.value), past = q ? [] : recent();
  hits = q ? find(q) : past.length ? past : ready.slice(0, 6);
  $("q-clear").hidden = !input.value;
  list.innerHTML = (q ? "" : `<li class="head" role="presentation">${past.length ? "Búsquedas recientes" : "Las más pobladas"}</li>`)
    + (hits.map((c, i) => `<li id="r${i}" role="option" aria-selected="false">${c.ready ? `<img src="img/s/${c.file}" alt="" width="320" height="269">` : `<span class="lot"></span>`}<span><b>${esc(c.name)}</b><small>${esc(c.prov === c.name ? regionOf(c) : c.prov)}${c.ready ? "" : ", sin maqueta"}</small></span></li>`).join("")
    || `<li class="none">${cities === ready ? "Cargando los pueblos…" : "No hay resultados."}</li>`);
  show(true);
  mark(q && hits.length ? 0 : -1);
}
function clear() { input.value = ""; $("q-clear").hidden = true; }
function choose(i) {
  const c = hits[i];
  if (!c) return;
  clear(); show(false); input.blur();
  remember(c);
  select(c);
}
input.addEventListener("input", render);
input.addEventListener("focus", render);
input.addEventListener("click", () => { if (list.hidden) render(); });
// The list stays when only the keyboard goes away; it closes when something else is touched or gets the focus.
input.addEventListener("blur", (e) => { if (e.relatedTarget && !$("top").contains(e.relatedTarget)) show(false); });
document.addEventListener("pointerdown", (e) => { if (!list.hidden && !$("top").contains(e.target)) { show(false); input.blur(); } }, true);
list.addEventListener("touchmove", () => input.blur(), { passive: true }); // reading the list: the keyboard is in the way
visualViewport?.addEventListener("resize", () => list.style.setProperty("--seen", `${Math.round(visualViewport.height)}px`));
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") choose(active);
  else if (e.key === "Escape") { if (input.value) { clear(); render(); } else { show(false); input.blur(); } e.stopPropagation(); }
  else if (hits.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    mark((active + (e.key === "ArrowDown" ? 1 : active < 0 ? 0 : -1) + hits.length) % hits.length);
  }
});
$("q-clear").addEventListener("mousedown", (e) => e.preventDefault());
$("q-clear").onclick = () => { clear(); input.focus(); render(); };
list.addEventListener("mousedown", (e) => e.preventDefault()); // keep the focus in the box
list.addEventListener("click", (e) => { const li = e.target.closest("li[id]"); if (li) choose(+li.id.slice(1)); });

// "/" jumps to the search box, Escape closes the city.
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || e.target.matches?.("input, select")) return;
  if (e.key === "/") { e.preventDefault(); input.focus(); }
  else if (e.key === "Escape" && selected) deselect();
});

// --- One link per city --------------------------------------------------------------
async function route() {
  const ine = location.hash.split("/")[1];
  if (ine && !byIne.has(ine)) await everyone;
  const c = byIne.get(ine);
  show(false);
  if (c) select(c, { push: false }); else deselect({ push: false });
}
addEventListener("popstate", route);
if (location.hash) route();
if (document.activeElement === input) render(); // typed before the map was ready

window.app = { map, minis }; // for scripts/probar.py
