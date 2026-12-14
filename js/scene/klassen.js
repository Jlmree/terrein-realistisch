// Rasters van de BGT-terreintypen en de bebouwing, gebruikt om objecten te plaatsen.

export const KLASSEN = ['gras', 'loofbos', 'naaldbos', 'gemengdbos', 'struiken', 'heide', 'akker', 'boomteelt', 'riet',
  'zand', 'erf', 'zandpad', 'grind', 'klinkers', 'asfalt', 'water', 'greppel', 'spoor'];
export const ID = Object.fromEntries(KLASSEN.map((k, i) => [k, i + 1])); // 0 = onbekend

// Scanline-vulling (even-oneven) van een polygoon met gaten, in wereldmeters (x oost, y noord).
function vulPolygoon(raster, m, maat, ringen, waarde) {
  const schaal = m / maat;
  const randen = [];
  let top = m, onder = 0;
  for (const ring of ringen) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const ax = (a[0] + maat / 2) * schaal, ay = (maat / 2 - a[1]) * schaal;
      const bx = (b[0] + maat / 2) * schaal, by = (maat / 2 - b[1]) * schaal;
      if (ay === by) continue;
      randen.push(ay < by ? [ax, ay, bx, by] : [bx, by, ax, ay]);
      top = Math.min(top, ay, by);
      onder = Math.max(onder, ay, by);
    }
  }
  for (let j = Math.max(0, Math.floor(top)); j < Math.min(m, Math.ceil(onder)); j++) {
    const y = j + 0.5;
    const snij = [];
    for (const [ax, ay, bx, by] of randen) {
      if (y >= ay && y < by) snij.push(ax + (bx - ax) * (y - ay) / (by - ay));
    }
    snij.sort((p, q) => p - q);
    for (let k = 0; k + 1 < snij.length; k += 2) {
      const i0 = Math.max(0, Math.round(snij[k])), i1 = Math.min(m, Math.round(snij[k + 1]));
      if (i1 > i0) raster.fill(waarde, j * m + i0, j * m + i1);
    }
  }
}

export function maakRasters(data) {
  const { maat } = data;
  const m = Math.min(2048, Math.ceil(maat * 2));
  const klasse = new Uint8Array(m * m);
  const gebouw = new Uint8Array(m * m);
  const volgorde = { begroeidterreindeel: 0, onbegroeidterreindeel: 1, waterdeel: 2, wegdeel: 3 };
  const typen = [...(data.typen ?? [])].sort((a, b) => volgorde[a.laag] - volgorde[b.laag]);
  for (const t of typen) vulPolygoon(klasse, m, maat, t.ringen, ID[t.klasse]);

  for (const pand of data.gebouwen.lod22 ?? []) {
    for (const vlak of pand.vlakken) {
      if (!vlak.dak) continue;
      vulPolygoon(gebouw, m, maat, vlak.ringen.map(r => r.map(i => [pand.verts[i * 3], pand.verts[i * 3 + 1]])), 1);
    }
  }
  for (const pand of data.gebouwen.footprints ?? []) vulPolygoon(gebouw, m, maat, pand.ringen, 1);

  const index = (x, z) => {
    const i = Math.floor((x / maat + 0.5) * m), j = Math.floor((z / maat + 0.5) * m);
    return i < 0 || j < 0 || i >= m || j >= m ? -1 : j * m + i;
  };
  return {
    m, klasse, gebouw,
    klasseOp: (x, z) => { const k = index(x, z); return k < 0 ? 0 : klasse[k]; },
    // is er bebouwing binnen 'straal' meter?
    bebouwd: (x, z, straal = 0) => {
      if (straal === 0) { const k = index(x, z); return k >= 0 && gebouw[k] === 1; }
      const stap = Math.max(maat / m, straal / 4);
      for (let dz = -straal; dz <= straal; dz += stap) {
        for (let dx = -straal; dx <= straal; dx += stap) {
          const k = index(x + dx, z + dz);
          if (k >= 0 && gebouw[k]) return true;
        }
      }
      return false;
    }
  };
}
