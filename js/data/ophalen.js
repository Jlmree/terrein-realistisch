// Stap 2: open data ophalen (AHN, luchtfoto, 3DBAG/BAG, BGT).
import { leesTiff } from './tiff.js';
import { vanRD, naarRD } from '../geo.js';

const AHN = 'https://service.pdok.nl/rws/ahn/wcs/v1_0';
const LUCHT = 'https://service.pdok.nl/hwh/luchtfotorgb/wms/v1_0';
const DRIEDBAG = 'https://api.3dbag.nl/collections/pand/items';
const BAG = 'https://api.pdok.nl/kadaster/bag/ogc/v2/collections/pand/items';
const BGT = 'https://api.pdok.nl/kadaster/bgt/ogc/v1/collections';
const RD_CRS = 'http://www.opengis.net/def/crs/EPSG/0/28992';

export async function haal(url, wat, pogingen = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (res.ok) return res;
      throw new Error(`fout ${res.status}`);
    } catch (e) {
      if (i >= pogingen) throw new Error(`${wat} ophalen mislukt (${e.message}). Controleer je internetverbinding en probeer het opnieuw.`);
      await new Promise(r => setTimeout(r, 800 * i));
    }
  }
}

// --- Hoogte -----------------------------------------------------------------
export async function haalHoogte(gebied, laag, n) {
  const { cx, cy, maat } = gebied;
  const h = maat / 2;
  const url = `${AHN}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${laag}&format=image/tiff` +
    `&subset=x(${cx - h},${cx + h})&subset=y(${cy - h},${cy + h})&scalesize=x(${n}),y(${n})`;
  const tif = await leesTiff(await (await haal(url, 'Hoogtedata (AHN)')).arrayBuffer());
  if (tif.breedte !== n || tif.hoogte !== n) throw new Error('De hoogtedienst gaf een raster met een onverwachte grootte.');
  return tif.data;
}

// Gaten (water, gebouwen) opvullen met een piramide: grof gemiddelde terug omhoog.
export function vulGaten(data, n) {
  if (!data.some(Number.isNaN)) return data;
  const m = Math.ceil(n / 2);
  const klein = new Float32Array(m * m).fill(NaN);
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < m; x++) {
      let som = 0, aantal = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const px = x * 2 + dx, py = y * 2 + dy;
          if (px >= n || py >= n) continue;
          const v = data[py * n + px];
          if (!Number.isNaN(v)) { som += v; aantal++; }
        }
      }
      if (aantal) klein[y * m + x] = som / aantal;
    }
  }
  if (n > 1) vulGaten(klein, m);
  const uit = Float32Array.from(data);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!Number.isNaN(uit[y * n + x])) continue;
      const v = klein[(y >> 1) * m + (x >> 1)];
      data[y * n + x] = Number.isNaN(v) ? 0 : v;
    }
  }
  return data;
}

// --- Luchtfoto --------------------------------------------------------------
export async function haalLuchtfoto(gebied, maxPixels) {
  const { cx, cy, maat } = gebied;
  const h = maat / 2;
  const px = Math.min(maxPixels, Math.ceil(maat / 0.08));
  // De WMS geeft maximaal ~2500 pixels per verzoek: grotere beelden in tegels ophalen.
  const k = Math.ceil(px / 2048);
  const deel = Math.ceil(px / k);
  const stap = maat / k;
  const tegel = async (i, j) => {
    const x = cx - h + i * stap, y = cy + h - (j + 1) * stap;
    const url = `${LUCHT}?service=WMS&version=1.3.0&request=GetMap&layers=Actueel_orthoHR&styles=&crs=EPSG:28992` +
      `&bbox=${x},${y},${x + stap},${y + stap}&width=${deel}&height=${deel}&format=image/jpeg`;
    const blob = await (await haal(url, 'Luchtfoto')).blob();
    if (!blob.type.startsWith('image/')) throw new Error('De luchtfotodienst gaf geen afbeelding terug.');
    return blob;
  };
  if (k === 1) return tegel(0, 0);
  const canvas = new OffscreenCanvas(deel * k, deel * k);
  const g = canvas.getContext('2d');
  await Promise.all(Array.from({ length: k * k }, async (_, t) => {
    const i = t % k, j = Math.floor(t / k);
    const beeld = await createImageBitmap(await tegel(i, j));
    g.drawImage(beeld, i * deel, j * deel);
    beeld.close();
  }));
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
}

// --- Gebouwen ---------------------------------------------------------------
function bboxRD({ cx, cy, maat }) {
  const h = maat / 2;
  return [cx - h, cy - h, cx + h, cy + h];
}

function bboxLonLat(gebied) {
  const [x0, y0, x1, y1] = bboxRD(gebied);
  const p = [vanRD(x0, y0), vanRD(x1, y0), vanRD(x1, y1), vanRD(x0, y1)];
  return [Math.min(...p.map(q => q.lon)), Math.min(...p.map(q => q.lat)),
    Math.max(...p.map(q => q.lon)), Math.max(...p.map(q => q.lat))].map(v => v.toFixed(6)).join(',');
}

// 3DBAG LoD2.2: per pand lokale vertices (x=oost, y=noord t.o.v. midden, z=NAP) en vlakken.
async function haal3DBAG(gebied, meld) {
  const basisUrl = `${DRIEDBAG}?bbox=${bboxRD(gebied).join(',')}&limit=100`;
  const panden = [];
  const gezien = new Set();
  let transform = null;

  const verwerk = d => {
    transform = d.metadata?.transform ?? transform;
    for (const f of d.features ?? []) {
      if (gezien.has(f.id)) continue;
      gezien.add(f.id);
      const { scale, translate } = f.transform ?? transform;
      const hoofd = f.CityObjects[f.id];
      const verts = new Float32Array(f.vertices.length * 3);
      f.vertices.forEach((v, i) => {
        verts[i * 3] = v[0] * scale[0] + translate[0] - gebied.cx;
        verts[i * 3 + 1] = v[1] * scale[1] + translate[1] - gebied.cy;
        verts[i * 3 + 2] = v[2] * scale[2] + translate[2];
      });
      const vlakken = [];
      for (const [naam, obj] of Object.entries(f.CityObjects)) {
        if (naam === f.id && hoofd.children?.length) continue;
        const g = obj.geometry?.find(q => q.lod === '2.2');
        if (!g) continue;
        const solide = g.type === 'Solid';
        const schillen = solide ? g.boundaries : [g.boundaries];
        const waarden = solide ? g.semantics?.values : [g.semantics?.values];
        schillen.forEach((schil, s) => schil.forEach((vlak, i) => {
          const soort = g.semantics?.surfaces[waarden?.[s]?.[i]]?.type;
          if (soort === 'GroundSurface') return;
          vlakken.push({ dak: soort === 'RoofSurface', ringen: vlak });
        }));
      }
      const a = hoofd?.attributes ?? {};
      if (vlakken.length) {
        panden.push({ id: f.id, verts, vlakken, dakType: a.b3_dak_type, maaiveld: a.b3_h_maaiveld, grondOpp: a.b3_opp_grond });
      }
    }
    meld?.(`${panden.length} panden`);
  };
  const pagina = async offset =>
    (await haal(offset ? `${basisUrl}&offset=${offset}` : basisUrl, '3D-gebouwen (3DBAG)')).json();

  const eerste = await pagina();
  verwerk(eerste);
  // offset telt in dezelfde eenheid als numberMatched, dus de vervolgpagina's kunnen parallel
  if (eerste.links?.some(l => l.rel === 'next')) {
    const offsets = [];
    for (let o = 101; o <= Math.min(eerste.numberMatched, 25000); o += 100) offsets.push(o);
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (offsets.length) verwerk(await pagina(offsets.shift()));
    }));
  }
  return panden;
}

async function alleFeatures(url, wat, maxPaginas, meld) {
  const uit = [];
  for (let p = 0; url && p < maxPaginas; p++) {
    const d = await (await haal(url, wat)).json();
    uit.push(...d.features);
    url = d.links?.find(l => l.rel === 'next')?.href;
    meld?.(`${uit.length}`);
  }
  return uit;
}

// Terugvaloptie: BAG-contouren; de hoogte wordt later uit het AHN bepaald.
async function haalBAG(gebied, meld) {
  const url = `${BAG}?f=json&limit=1000&bbox=${bboxLonLat(gebied)}&crs=${RD_CRS}`;
  const features = await alleFeatures(url, 'Gebouwcontouren (BAG)', 20, meld);
  return features.map(f => ({
    id: f.properties.identificatie,
    ringen: (f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates[0])
      .map(r => r.map(([x, y]) => [x - gebied.cx, y - gebied.cy]))
  }));
}

export async function haalGebouwen(gebied, meld) {
  try {
    const lod22 = await haal3DBAG(gebied, meld);
    return { lod22, footprints: null };
  } catch (e) {
    console.warn('3DBAG niet beschikbaar, terugval op BAG', e);
    meld?.('3DBAG niet bereikbaar, BAG-contouren gebruiken…');
    return { lod22: null, footprints: await haalBAG(gebied, meld) };
  }
}

// --- Terreintypen (BGT) -----------------------------------------------------
function klasseVan(laag, p) {
  if (laag === 'waterdeel') return /droge/.test(p.type ?? '') ? 'greppel' : 'water';
  if (laag === 'wegdeel') {
    const v = p.fysiek_voorkomen;
    if (v === 'onverhard') return 'zandpad';
    if (v === 'half verhard') return 'grind';
    if (v === 'open verharding') return /rijbaan|voetpad|fietspad|inrit|parkeer|woonerf/.test(p.functie ?? '') ? 'klinkers' : 'grind';
    return 'asfalt';
  }
  if (laag === 'spoor') return 'spoor';
  const t = p.fysiek_voorkomen ?? '';
  if (t === 'loofbos') return 'loofbos';
  if (t === 'naaldbos') return 'naaldbos';
  if (t === 'gemengd bos') return 'gemengdbos';
  if (t === 'houtwal' || t === 'struiken') return 'struiken';
  if (t === 'heide') return 'heide';
  if (t === 'bouwland') return 'akker';
  if (t === 'fruitteelt' || t === 'boomteelt') return 'boomteelt';
  if (t.startsWith('grasland') || t === 'groenvoorziening') return 'gras';
  if (t === 'moeras' || t === 'rietland' || t === 'kwelder') return 'riet';
  if (t === 'duin' || t === 'zand') return 'zand';
  if (t === 'erf') return 'erf';
  if (t === 'onverhard') return 'zandpad';
  if (t === 'half verhard') return 'grind';
  if (t === 'open verharding') return 'klinkers';
  if (t === 'gesloten verharding') return 'asfalt';
  return 'gras';
}

export async function haalTerreintypen(gebied, meld) {
  const lagen = ['begroeidterreindeel', 'onbegroeidterreindeel', 'wegdeel', 'waterdeel', 'overbruggingsdeel'];
  const nu = new Date().toISOString().slice(0, 19) + 'Z';
  const uit = [];
  for (const laag of lagen) {
    meld?.(laag.replace('deel', ''));
    const url = `${BGT}/${laag}/items?f=json&limit=1000&bbox=${bboxLonLat(gebied)}&crs=${RD_CRS}&datetime=${nu}`;
    for (const f of await alleFeatures(url, 'Terreintypen (BGT)', 25)) {
      const p = f.properties;
      // Brugdekken en wegen erboven worden los opgebouwd; tunnels slaan we over.
      let brug = null;
      if (laag === 'overbruggingsdeel') {
        if (p.type_overbruggingsdeel !== 'dek' || p.relatieve_hoogteligging < 0) continue;
        brug = 'dek';
      } else if (p.relatieve_hoogteligging > 0 && laag === 'wegdeel') brug = 'weg';
      else if (p.relatieve_hoogteligging !== 0) continue;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const poly of polys) {
        if (brug) {
          uit.push({ laag: 'brug', soort: brug, ringen: poly.map(r => r.map(([x, y]) => [x - gebied.cx, y - gebied.cy])) });
          continue;
        }
        uit.push({
          laag, klasse: klasseVan(laag, p), functie: p.functie ?? p.type ?? '',
          ringen: poly.map(r => r.map(([x, y]) => [x - gebied.cx, y - gebied.cy]))
        });
      }
    }
  }
  return uit;
}

export { naarRD };
