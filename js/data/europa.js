// Buiten Nederland: hoogte (Terrain Tiles), OpenStreetMap (OpenFreeMap) en Sentinel-2-satellietbeeld.
// Levert dezelfde gegevensvorm als de Nederlandse bronnen.
import Pbf from 'https://cdn.jsdelivr.net/npm/pbf@4.0.2/+esm';
import { VectorTile, classifyRings } from 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.5/+esm';
import { haal } from './ophalen.js';
import { lokaal } from '../geo.js';
import { knip } from '../scene/grond.js';
import { toeval } from '../scene/texturen.js';

const HOOGTE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const SATELLIET = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g';
const VECTOR = 'https://tiles.openfreemap.org/planet';
const Z = 14;

const tegelX = lon => (lon + 180) / 360 * 2 ** Z;
const tegelY = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** Z;
const lonVan = x => x / 2 ** Z * 360 - 180;
const latVan = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** Z))) * 180 / Math.PI;

function tegelsVoor(proj, maat) {
  const h = maat / 2 + 20;
  const hoeken = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => proj.inverse([x, y]));
  const xs = hoeken.map(p => Math.floor(tegelX(p[0]))), ys = hoeken.map(p => Math.floor(tegelY(p[1])));
  const uit = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) uit.push({ x, y });
  }
  return uit;
}

// Plakt rastertegels aan elkaar tot één canvas.
async function mozaiek(tegels, url, wat) {
  const x0 = Math.min(...tegels.map(t => t.x)), y0 = Math.min(...tegels.map(t => t.y));
  const w = Math.max(...tegels.map(t => t.x)) - x0 + 1, h = Math.max(...tegels.map(t => t.y)) - y0 + 1;
  const canvas = new OffscreenCanvas(w * 256, h * 256);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  await Promise.all(tegels.map(async t => {
    const blob = await (await haal(url(t), wat)).blob();
    const beeld = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    g.drawImage(beeld, (t.x - x0) * 256, (t.y - y0) * 256);
    beeld.close();
  }));
  return { canvas, g, x0, y0 };
}

export async function haalHoogteEuropa(gebied, n) {
  const proj = lokaal(gebied.lat, gebied.lon);
  const { g, canvas, x0, y0 } = await mozaiek(tegelsVoor(proj, gebied.maat), t => `${HOOGTE}/${Z}/${t.x}/${t.y}.png`, 'Hoogtedata');
  const w = canvas.width, px = g.getImageData(0, 0, w, canvas.height).data;
  const hoogte = (i, j) => {
    const o = (Math.min(canvas.height - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i))) * 4;
    // dieptes op zee niet meenemen
    return Math.max(-6, px[o] * 256 + px[o + 1] + px[o + 2] / 256 - 32768);
  };
  const uit = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [lon, lat] = proj.inverse([((i + 0.5) / n - 0.5) * gebied.maat, (0.5 - (j + 0.5) / n) * gebied.maat]);
      const fx = (tegelX(lon) - x0) * 256 - 0.5, fy = (tegelY(lat) - y0) * 256 - 0.5;
      const a = Math.floor(fx), b = Math.floor(fy), tx = fx - a, ty = fy - b;
      uit[j * n + i] = (hoogte(a, b) * (1 - tx) + hoogte(a + 1, b) * tx) * (1 - ty) +
        (hoogte(a, b + 1) * (1 - tx) + hoogte(a + 1, b + 1) * tx) * ty;
    }
  }
  return strijkGlad(uit, n, Math.round(18 / (gebied.maat / n)));
}

// Het hoogtemodel bevat in steden ook daken en bomen; licht gladstrijken haalt die bulten eruit.
function strijkGlad(bron, n, r) {
  if (r < 1) return bron;
  const veeg = (b, stap, over) => {
    const uit = new Float32Array(b.length);
    for (let a = 0; a < n; a++) {
      let som = 0;
      const lees = k => b[a * over + Math.min(n - 1, Math.max(0, k)) * stap];
      for (let k = -r; k <= r; k++) som += lees(k);
      for (let k = 0; k < n; k++) {
        uit[a * over + k * stap] = som / (2 * r + 1);
        som += lees(k + r + 1) - lees(k - r);
      }
    }
    return uit;
  };
  for (let i = 0; i < 2; i++) bron = veeg(veeg(bron, 1, n), n, 1);
  return bron;
}

// --- OpenStreetMap ------------------------------------------------------------
const WEGEN = {
  motorway: 11, trunk: 10, primary: 8, secondary: 7, tertiary: 6.5, minor: 5.5, service: 3.5,
  track: 2.8, path: 1.8, rail: 3.2
};
const LAND = {
  wood: 'gemengdbos', forest: 'gemengdbos', grass: 'gras', farmland: 'akker', sand: 'zand', rock: 'zand',
  wetland: 'riet', ice: 'zand'
};
const SUB = { heath: 'heide', scrub: 'struiken', orchard: 'boomteelt', vineyard: 'boomteelt', fell: 'heide', beach: 'zand' };

// lijn met breedte -> vierhoek per lijnstuk
function stroken(punten, breedte) {
  const uit = [];
  for (let i = 0; i + 1 < punten.length; i++) {
    const [ax, ay] = punten[i], [bx, by] = punten[i + 1];
    const l = Math.hypot(bx - ax, by - ay);
    if (l < 0.1) continue;
    const ux = (bx - ax) / l * breedte / 2, uy = (by - ay) / l * breedte / 2;
    uit.push([[ax - ux - uy, ay - uy + ux], [bx + ux - uy, by + uy + ux], [bx + ux + uy, by + uy - ux], [ax - ux + uy, ay - uy - ux]]);
  }
  return uit;
}

export async function haalOSM(gebied, meld) {
  const proj = lokaal(gebied.lat, gebied.lon);
  const h = gebied.maat / 2;
  const sjabloon = (await (await haal(VECTOR, 'OpenStreetMap-kaart')).json()).tiles[0];
  const typen = [], footprints = [], bruggen = [];
  let klaar = 0;
  const tegels = tegelsVoor(proj, gebied.maat);

  await Promise.all(tegels.map(async t => {
    const url = sjabloon.replace('{z}', Z).replace('{x}', t.x).replace('{y}', t.y);
    const tegel = new VectorTile(new Pbf(new Uint8Array(await (await haal(url, 'OpenStreetMap-kaart')).arrayBuffer())));
    const naarMeters = (p, extent) => proj.forward([lonVan(t.x + p[0] / extent), latVan(t.y + p[1] / extent)]);
    const raaktGebied = ring => {
      const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
      return Math.max(...xs) > -h && Math.min(...xs) < h && Math.max(...ys) > -h && Math.min(...ys) < h;
    };
    const elk = (naam, doe) => {
      const laag = tegel.layers[naam];
      for (let i = 0; i < (laag?.length ?? 0); i++) doe(laag.feature(i), laag.extent);
    };
    // vlakken worden op de tegelrand afgeknipt, anders tellen ze dubbel
    const vlakken = (f, extent) => classifyRings(f.loadGeometry()).map(polygoon => polygoon.map(ring => {
      const half = extent / 2;
      return knip(ring.slice(0, -1).map(p => [p.x - half, p.y - half]), half)
        .map(([x, y]) => naarMeters([x + half, y + half], extent));
    }).filter(r => r.length >= 3)).filter(p => p.length && raaktGebied(p[0]));

    const vlakLaag = (naam, laagNaam, klasse) => elk(naam, (f, extent) => {
      if (f.type !== 3 || f.properties.brunnel === 'tunnel') return;
      const k = klasse(f.properties);
      if (!k) return;
      for (const ringen of vlakken(f, extent)) typen.push({ laag: laagNaam, klasse: k[0], functie: k[1] ?? '', ringen });
    });
    vlakLaag('landuse', 'begroeidterreindeel', p => (/residential|suburb|neighbourhood|industrial|commercial|retail|garages|school/.test(p.class) ? ['erf']
      : /pitch|cemetery|stadium|playground|recreation/.test(p.class) ? ['gras'] : null));
    vlakLaag('landcover', 'onbegroeidterreindeel', p => {
      const k = SUB[p.subclass] ?? LAND[p.class];
      return k ? [k] : null;
    });
    vlakLaag('water', 'waterdeel', p => (p.class === 'swimming_pool' ? ['water', 'bad']
      : ['water', p.class === 'ocean' ? 'zee' : p.class === 'lake' ? 'watervlakte' : 'waterloop']));

    const lijnen = (f, extent) => f.loadGeometry().map(l => l.map(p => naarMeters([p.x, p.y], extent)));
    const binnenTegel = (l, extent) => l.some(p => p.x >= 0 && p.x <= extent && p.y >= 0 && p.y <= extent);
    elk('waterway', (f, extent) => {
      const breedte = { canal: 6, river: 5, stream: 2.2, ditch: 1.4, drain: 1.4 }[f.properties.class];
      if (!breedte || f.properties.brunnel === 'tunnel' || f.properties.intermittent) return;
      for (const l of lijnen(f, extent)) {
        for (const ring of stroken(l, breedte)) if (raaktGebied(ring)) typen.push({ laag: 'waterdeel', klasse: 'water', functie: 'waterloop', ringen: [ring] });
      }
    });
    elk('transportation', (f, extent) => {
      const { class: soort, brunnel, surface } = f.properties;
      const breedte = WEGEN[soort];
      if (f.type !== 2 || !breedte || brunnel === 'tunnel') return;
      const klasse = soort === 'rail' ? 'spoor' : soort === 'track' ? 'zandpad'
        : soort === 'path' ? (f.properties.subclass === 'pedestrian' ? 'klinkers' : 'grind')
          : surface === 'unpaved' ? 'grind' : 'asfalt';
      const functie = /primary|secondary|tertiary|minor|service/.test(soort) ? 'rijbaan lokale weg' : '';
      const ruw = f.loadGeometry().filter(l => binnenTegel(l, extent));
      for (const l of ruw.map(l => l.map(p => naarMeters([p.x, p.y], extent)))) {
        if (brunnel === 'bridge') {
          for (const ring of stroken(l, breedte + 0.8)) if (raaktGebied(ring)) bruggen.push({ soort: 'lijn', lijn: l, ringen: [ring] });
          continue;
        }
        for (const ring of stroken(l, breedte)) if (raaktGebied(ring)) typen.push({ laag: 'wegdeel', klasse, functie, ringen: [ring] });
      }
    });
    elk('building', (f, extent) => {
      if (f.type !== 3 || f.properties.hide_3d) return;
      for (const [buiten] of classifyRings(f.loadGeometry())) {
        // een pand hoort bij de tegel waarin zijn middelpunt ligt
        const mx = buiten.reduce((s, p) => s + p.x, 0) / buiten.length, my = buiten.reduce((s, p) => s + p.y, 0) / buiten.length;
        if (mx < 0 || mx >= extent || my < 0 || my >= extent) continue;
        const ring = buiten.map(p => naarMeters([p.x, p.y], extent));
        if (ring.some(([x, y]) => Math.abs(x) > h || Math.abs(y) > h)) continue;
        footprints.push({ id: `${t.x}-${t.y}-${footprints.length}`, ringen: [ring], hoogte: f.properties.render_height || 6 });
      }
    });
    meld?.(`${++klaar}/${tegels.length} tegels`);
  }));

  markeerMeren(typen);
  return { typen, footprints, bruggen };
}

// Alleen flinke meren krijgen golven; kleine plassen blijven rustig.
function markeerMeren(typen) {
  const opp = r => Math.abs(r.reduce((s, p, i) => {
    const q = r[(i + 1) % r.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0)) / 2;
  const meren = typen.filter(t => t.functie === 'watervlakte');
  const totaal = meren.reduce((s, t) => s + opp(t.ringen[0]), 0);
  if (totaal < 20000) for (const t of meren) t.functie = 'waterloop';
}

// --- Grondtextuur ------------------------------------------------------------
const KLEUR = {
  gras: '#5f7a38', gemengdbos: '#33451f', struiken: '#4a5a2c', heide: '#6e5560', akker: '#8d7a4e', boomteelt: '#67753a',
  riet: '#77743f', zand: '#c2ad83', erf: '#8b8a76', zandpad: '#a08a64', grind: '#99927f', klinkers: '#8b6a5c',
  asfalt: '#55585c', water: '#2f4a52', spoor: '#6a625a'
};

// Een scherpe luchtfoto bestaat hier niet: we schilderen de kaart en mengen er satellietkleur doorheen.
export async function maakGrondbeeld(gebied, typen, dtm, n, px) {
  const { maat } = gebied;
  const canvas = new OffscreenCanvas(px, px);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = KLEUR.gras;
  g.fillRect(0, 0, px, px);
  const s = px / maat;
  const volgorde = { begroeidterreindeel: 0, onbegroeidterreindeel: 1, waterdeel: 2, wegdeel: 3 };
  for (const t of [...typen].sort((a, b) => volgorde[a.laag] - volgorde[b.laag])) {
    g.fillStyle = KLEUR[t.klasse];
    g.beginPath();
    for (const ring of t.ringen) {
      ring.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo']((x + maat / 2) * s, (maat / 2 - y) * s));
      g.closePath();
    }
    g.fill('evenodd');
  }

  // satellietbeeld (10 m per pixel) voor de grote kleurverschillen
  const proj = lokaal(gebied.lat, gebied.lon);
  let sat = null;
  try {
    sat = await mozaiek(tegelsVoor(proj, maat), t => `${SATELLIET}/${Z}/${t.y}/${t.x}.jpg`, 'Satellietbeeld');
  } catch (e) {
    console.warn(e);
  }
  if (sat) {
    const h = maat / 2;
    const naarPixel = (x, y) => {
      const [lon, lat] = proj.inverse([x, y]);
      return [(tegelX(lon) - sat.x0) * 256, (tegelY(lat) - sat.y0) * 256];
    };
    const a = naarPixel(-h, h), b = naarPixel(h, -h);
    g.globalAlpha = 0.45;
    g.drawImage(sat.canvas, a[0], a[1], b[0] - a[0], b[1] - a[1], 0, 0, px, px);
    g.globalAlpha = 1;
  }

  // korrel, en kale rots op steile hellingen
  const beeld = g.getImageData(0, 0, px, px), d = beeld.data;
  const r = toeval(5), cel = maat / n;
  const fijn = Array.from({ length: 4096 }, () => r() - 0.5);
  const helling = (i, j) => {
    const k = j * n + i;
    return Math.hypot((dtm[k + (i < n - 1 ? 1 : 0)] - dtm[k - (i > 0 ? 1 : 0)]) / (2 * cel),
      (dtm[k + (j < n - 1 ? n : 0)] - dtm[k - (j > 0 ? n : 0)]) / (2 * cel));
  };
  for (let y = 0; y < px; y++) {
    const j = Math.floor(y / px * n);
    for (let x = 0; x < px; x++) {
      const o = (y * px + x) * 4;
      const ruw = fijn[(x * 7 + y * 131) & 4095] * 22 + fijn[((x >> 4) * 61 + (y >> 4) * 17) & 4095] * 16;
      const rots = Math.min(1, Math.max(0, (helling(Math.floor(x / px * n), j) - 0.75) * 2.5));
      const grijs = 118 + ruw * 1.6;
      for (let c = 0; c < 3; c++) d[o + c] = d[o + c] * (1 - rots) + grijs * rots + ruw;
    }
  }
  g.putImageData(beeld, 0, 0);
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
}

export async function haalEuropa(gebied, n, px, stap) {
  const [dtm, osm] = await Promise.all([
    stap('hoogte', () => haalHoogteEuropa(gebied, n)),
    stap('gebouwen', m => haalOSM(gebied, m))
  ]);
  const foto = await stap('luchtfoto', () => maakGrondbeeld(gebied, osm.typen, dtm, n, px));
  await stap('terreintypen', async () => {});
  return {
    ...gebied, bron: 'europa', n, dtm, dsm: dtm, foto,
    gebouwen: { lod22: null, footprints: osm.footprints }, typen: osm.typen, bruggen: osm.bruggen
  };
}
