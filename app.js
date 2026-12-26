import * as maplibregl from "./vendor/maplibre-gl.mjs";
import { createMinis } from "./minis.js";

const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat("es-ES", { useGrouping: "always" });
const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const narrow = matchMedia("(max-width: 720px) and (min-height: 501px)"); // same as style.css

function fail(text) { $("fail").textContent = text; $("fail").hidden = false; }

const load = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });

let raw, spain;
const debug = new URLSearchParams(location.search).has("debug"); // shows which model made each miniature
let models = {};
try {
  [raw, spain] = await Promise.all([load("data/municipios.json"), load("data/espana.json")]);
  if (debug) models = await load("data/modelos.json");
} catch (e) {
  fail("No se han podido cargar los datos del mapa. Recarga la página para volver a intentarlo.");
  throw e;
}

const cities = raw.municipios.map(([ine, name, prov, pop, lat, lon, wiki, sights], i) => {
  const alt = wiki.replace(/_/g, " ").replace(/ \(.*\)$/, "");
  // Double official names get the short, usual one on the map; the panel shows the full name.
  const label = name.split("/").find((part) => fold(part) === fold(alt)) ?? name;
  return { ine, name, label, prov: raw.provincias[prov], pop, lat, lon, wiki, sights, ready: !!sights, rank: i + 1, keys: [...new Set([fold(name), ...name.split("/").map(fold), fold(alt)])] };
});
const byIne = new Map(cities.map((c) => [c.ine, c]));
const ready = cities.filter((c) => c.ready);

const collection = (list) => ({
  type: "FeatureCollection",
  features: list.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] }, properties: { ine: c.ine, name: c.name, pop: c.pop } })),
});

const only = (capa) => ["==", ["get", "capa"], capa];
const COLOR = { backdrop: "#b9c9ce", land: "#dfe0c6", line: "#b9b99a", water: "#94b4bf", wood: "#cdd5b0", road: "#f6f4e8", edge1: "#8a6549", edge2: "#67493a", ink: "#25292b" };
const fadeEdge = ["interpolate", ["linear"], ["zoom"], 7.4, 1, 8.2, 0];

const style = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    spain: { type: "geojson", data: spain, attribution: `Límites: <a href="https://www.ign.es/" target="_blank" rel="noopener">© Instituto Geográfico Nacional</a> (CC BY 4.0) · Población: INE · Maquetas generadas con IA` },
    osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    pending: { type: "geojson", data: collection(cities.filter((c) => !c.ready)) },
    reserved: { type: "geojson", data: collection([]) },
  },
  layers: [
    { id: "backdrop", type: "background", paint: { "background-color": COLOR.backdrop } },
    { id: "edge2", type: "fill", source: "spain", filter: only("canto2"), paint: { "fill-color": COLOR.edge2, "fill-opacity": fadeEdge } },
    { id: "edge1", type: "fill", source: "spain", filter: only("canto1"), paint: { "fill-color": COLOR.edge1, "fill-opacity": fadeEdge } },
    { id: "land", type: "fill", source: "spain", filter: only("tierra"), paint: { "fill-color": COLOR.land } },
    { id: "wood", type: "fill", source: "osm", "source-layer": "landcover", minzoom: 9, filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": COLOR.wood, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0, 10, 1] } },
    { id: "river", type: "line", source: "osm", "source-layer": "waterway", minzoom: 7, filter: ["==", ["get", "class"], "river"], paint: { "line-color": COLOR.water, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.8, 12, 3] } },
    { id: "water", type: "fill", source: "osm", "source-layer": "water", minzoom: 7, filter: ["!=", ["get", "class"], "ocean"], paint: { "fill-color": COLOR.water } },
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
      paint: { "text-color": "#5d6461", "text-halo-color": COLOR.land, "text-halo-width": 1.5 },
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
  const top = box($("top")), tools = box($("tools")), panel = $("panel").hidden ? null : box($("panel")), strip = box($("strip"));
  if (narrow.matches) return { top: Math.max(top.bottom, tools.bottom) + 8, bottom: innerHeight - (panel ?? strip).top + 8, left: 0, right: 0 };
  const side = panel || innerWidth / innerHeight > 1.25;
  return { top: side ? tools.bottom : top.bottom, bottom: 24, left: side ? (panel ?? top).right * (panel ? 1 : 0.92) : 0, right: 0 };
}
const framing = (room) => ({ top: room.top + 18, bottom: room.bottom + 18, left: room.left + 14, right: room.right + 14 });

let map;
try {
  map = new maplibregl.Map({
    container: "map", style, bounds: HOME, fitBoundsOptions: { padding: framing(freeRoom()) },
    minZoom: 3.5, maxZoom: 13, maxBounds: [[-30, 20], [16, 50]], dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: false, renderWorldCopies: false,
    locale: { "NavigationControl.ZoomIn": "Acercar", "NavigationControl.ZoomOut": "Alejar", "AttributionControl.ToggleAttribution": "Créditos" },
  });
} catch (e) {
  fail("Este navegador no puede mostrar el mapa porque no tiene WebGL activo.");
  throw e;
}
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

function lot() {
  const c = Object.assign(document.createElement("canvas"), { width: 40, height: 28 });
  const g = c.getContext("2d");
  const poly = (fill, ...p) => { g.fillStyle = fill; g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.fill(); };
  poly(COLOR.edge1, [2, 11], [20, 21], [20, 27], [2, 17]);
  poly(COLOR.edge2, [38, 11], [20, 21], [20, 27], [38, 17]);
  poly("#c9b48f", [20, 1], [38, 11], [20, 21], [2, 11]);
  return g.getImageData(0, 0, 40, 28);
}
map.setMissingStyleImageResolver(async (id) => {
  if (id === "lot") map.addImage("lot", lot(), { pixelRatio: 2 });
  if (id === "blank") map.addImage("blank", { width: 100, height: 76, data: new Uint8Array(100 * 76 * 4) });
});

// On small screens the credits stay folded behind their (i) button.
function foldCredits() {
  if (innerWidth <= 1000 || innerHeight <= 500) document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
}

let reserved = collection([]);
const reserve = () => map.getSource("reserved")?.setData(reserved);
map.once("load", reserve);
const minis = createMinis(map, ready, {
  onReserve(list) {
    reserved = collection(list.map((r) => r.c));
    // MapLibre books the size of the next zoom level, so ask for less than is drawn.
    list.forEach((r, i) => r.widths.forEach((w, k) => { reserved.features[i].properties[`z${k + 4}`] = +(w * 0.0072).toFixed(3); }));
    reserve();
  },
});
$("strip-list").innerHTML = ready.map((c) => `<li><button type="button" data-ine="${c.ine}"><img src="img/s/${c.ine}.webp" alt="" width="320" height="269" loading="lazy"><span>${esc(c.name)}</span></button></li>`).join("");
$("strip-count").textContent = `${ready.length} maquetas`;
map.once("load", foldCredits);

// --- Debug: open the map with ?debug to see the model behind each miniature ----------
const ENGINE = { codex: "Codex", gemini: "Gemini", magnific: "Muse" };
const modelText = (c) => { const [, image, agent, day] = models[c.ine]; return `${image}, con ${agent}. ${day.split("-").reverse().join("/")}`; };
if (debug) {
  const made = (e) => ready.filter((c) => models[c.ine]?.[0] === e);
  const names = (e) => made(e).map((c) => `.minis .name[data-ine="${c.ine}"]`).join();
  document.head.append(Object.assign(document.createElement("style"), { textContent: Object.keys(ENGINE).filter((e) => made(e).length).map((e) => `${names(e)} { background: var(--${e}); }`).join("\n") }));
  document.body.classList.add("debug");
  const gallery = Object.assign(document.createElement("dialog"), { id: "models" });
  document.body.append(gallery);
  for (const e of Object.keys(ENGINE)) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: e, textContent: `${ENGINE[e]}: ${made(e).length}` });
    b.onclick = () => {
      gallery.innerHTML = `<header><h2>${b.textContent}</h2><button type="button" class="shut">Cerrar</button></header>
        <ul>${made(e).map((c) => `<li><button type="button" data-ine="${c.ine}"><img src="img/m/${c.ine}.webp" alt="" width="640" height="538" loading="lazy"><b>${esc(c.name)}</b></button></li>`).join("")}</ul>`;
      gallery.showModal();
      gallery.scrollTop = 0;
    };
    $("tools").append(b);
  }
  gallery.onclick = (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.ine) openViewer(byIne.get(b.dataset.ine));
    else if (b) gallery.close();
  };
}

// --- Selecting a city ---------------------------------------------------------------
let selected = null, place = HOME; // `place`: region on screen until the user moves the map
const slug = (c) => `#/${c.ine}/${fold(c.name).replace(/ /g, "-")}`;
const people = (c) => `${fmt.format(c.pop)} habitantes`;

function nearest(c) {
  const k = Math.cos((c.lat * Math.PI) / 180);
  const d = (o) => Math.hypot((o.lon - c.lon) * k, o.lat - c.lat);
  return ready.filter((o) => o !== c).sort((a, b) => d(a) - d(b)).slice(0, 3);
}

// Puts the city in the middle of the free room, close enough to enjoy its miniature.
function focusOn(c, animate = true) {
  const padding = freeRoom();
  const size = Math.min(380, (innerWidth - padding.left - padding.right) * 0.74, (innerHeight - padding.top - padding.bottom) * 0.95);
  const view = { center: [c.lon, c.lat], zoom: c.ready ? minis.zoomFor(c, size) : 9.6, padding };
  if (animate) map.flyTo({ ...view, speed: 1.4, maxDuration: 3500 }); else map.jumpTo(view);
}

function select(c, { fly = true, push = true } = {}) {
  selected = c;
  moved = false;
  place = null;
  foldCredits();
  const panel = $("panel");
  panel.innerHTML = `
    <button type="button" class="close" aria-label="Cerrar ficha">×</button>
    <h2>${esc(c.name)}</h2>
    <p class="where">${c.prov === c.name ? "" : `${esc(c.prov)}. `}${people(c)}</p>
    ${c.ready
      ? `<ul aria-label="Lo que verás en la maqueta">${c.sights.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`
      : `<p class="pending">Su maqueta aún no está construida. Las construimos de más a menos habitantes y esta es la número ${fmt.format(c.rank)}.</p>`}
    ${models[c.ine] ? `<p class="model"><b class="${models[c.ine][0]}">${ENGINE[models[c.ine][0]]}</b> ${esc(modelText(c))}</p>` : ""}
    <div class="panel-actions">
      ${c.ready ? `<button type="button" class="open">Ver maqueta grande</button>` : ""}
      <a href="https://es.wikipedia.org/wiki/${encodeURIComponent(c.wiki)}" target="_blank" rel="noopener">Wikipedia</a>
    </div>
    <p class="near">Maquetas más cercanas<br>${nearest(c).map((o) => `<button type="button" data-ine="${o.ine}">${esc(o.name)}</button>`).join("")}</p>`;
  panel.hidden = false;
  panel.scrollTop = 0;
  document.body.classList.add("has-panel");
  minis.select(c);
  document.title = `${c.name} · España en miniatura`;
  if (push && location.hash !== slug(c)) history.pushState(null, "", slug(c));
  if (fly) focusOn(c);
}

function deselect({ push = true } = {}) {
  selected = null;
  minis.select(null);
  $("panel").hidden = true;
  document.body.classList.remove("has-panel");
  document.title = "España en miniatura";
  if (push && location.hash) history.pushState(null, "", location.pathname + location.search);
}

function goTo(bounds, animate = true) {
  deselect();
  place = bounds;
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  map.fitBounds(bounds, { padding: framing(freeRoom()), speed: 1.6, maxDuration: 3500, animate });
}
// Turning the phone or resizing the window keeps in view what was being looked at.
let moved = false;
map.on("movestart", (e) => { if (e.originalEvent) { place = null; moved = true; } });
map.on("resize", () => {
  if (selected && !moved) focusOn(selected, false);
  else if (place) { const p = place; goTo(p, false); }
});

function openViewer(c) {
  $("viewer-img").src = `img/l/${c.ine}.webp`;
  $("viewer-img").alt = `Maqueta de ${c.name}: ${c.sights.join(", ")}`;
  $("viewer-name").textContent = models[c.ine] ? `${c.name} (${ENGINE[models[c.ine][0]]})` : c.name;
  $("viewer").showModal();
}

$("panel").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.classList.contains("close")) { deselect(); map.getCanvas().focus(); }
  else if (b.classList.contains("open")) openViewer(selected);
  else select(byIne.get(b.dataset.ine));
});
$("viewer-close").onclick = () => $("viewer").close();
$("viewer").onclick = (e) => { if (e.target === $("viewer")) $("viewer").close(); };

map.on("click", (e) => {
  const c = byIne.get(minis.cityAt(e.originalEvent.target) ?? map.queryRenderedFeatures(e.point, { layers: ["pending"] })[0]?.properties.ine);
  if (!c) return;
  if (c === selected && c.ready) openViewer(c); else select(c);
});
map.on("mouseenter", "pending", () => { map.getCanvas().style.cursor = "pointer"; });
map.on("mouseleave", "pending", () => { map.getCanvas().style.cursor = ""; });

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

function find(text) {
  const q = fold(text);
  if (!q) return [];
  const score = (c) => Math.min(...c.keys.map((k) => (k === q ? 0 : k.startsWith(q) ? 1 : ` ${k}`.includes(` ${q}`) ? 2 : k.includes(q) ? 3 : 9)));
  // `cities` is already sorted by population and sort() is stable.
  return cities.map((c) => [score(c), c]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).slice(0, 8).map(([, c]) => c);
}
function mark(i) {
  active = i;
  [...list.children].forEach((li, k) => { if (li.id) li.setAttribute("aria-selected", k === i); });
  if (i >= 0) { input.setAttribute("aria-activedescendant", `r${i}`); list.children[i].scrollIntoView({ block: "nearest" }); }
  else input.removeAttribute("aria-activedescendant");
}
function show(open) { list.hidden = !open; input.setAttribute("aria-expanded", open); }
function render() {
  hits = find(input.value);
  list.innerHTML = hits.map((c, i) => `<li id="r${i}" role="option" aria-selected="false">${c.ready ? `<img src="img/s/${c.ine}.webp" alt="">` : `<span class="lot"></span>`}<span><b>${esc(c.name)}</b><small>${esc(c.prov)}${c.ready ? "" : ", sin maqueta aún"}</small></span></li>`).join("")
    || `<li class="none">Ningún municipio se llama así.</li>`;
  show(!!fold(input.value));
  mark(hits.length ? 0 : -1);
}
function choose(i) {
  if (!hits[i]) return;
  input.value = ""; show(false); input.blur();
  select(hits[i]);
}
input.addEventListener("input", render);
input.addEventListener("focus", () => { if (fold(input.value)) render(); });
input.addEventListener("blur", () => show(false));
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") choose(active);
  else if (e.key === "Escape") { input.value = ""; show(false); }
  else if (hits.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    mark((active + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
  }
});
list.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus so blur does not close the list first
list.addEventListener("click", (e) => { const li = e.target.closest("li[id]"); if (li) choose(+li.id.slice(1)); });

// --- One link per city --------------------------------------------------------------
function route() {
  const c = byIne.get(location.hash.split("/")[1]);
  if (c) select(c, { push: false }); else deselect({ push: false });
}
addEventListener("popstate", route);
if (location.hash) map.once("load", route);
