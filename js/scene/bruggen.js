// Bruggen en viaducten. Het maaiveld (DTM) laat ze weg: we bouwen ze als losse dekken.
// Nederland: BGT-brugdekken op de hoogte van het oppervlaktemodel (DSM).
// Elders: OpenStreetMap-lijnen, recht van oever tot oever.
import * as THREE from 'three';
import { knip, verdeelInVakken } from './grond.js';

const DIKTE = { dek: 0.9, weg: 0.4, lijn: 0.7 };

function binnen(x, y, ringen) {
  let in_ = false;
  for (const r of ringen) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) in_ = !in_;
    }
  }
  return in_;
}

// Kleinste kwadraten via Gauss-eliminatie.
function losOp(rijen, waarden) {
  const n = rijen[0].length;
  const a = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  rijen.forEach((r, k) => {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) a[i][j] += r[i] * r[j];
      a[i][n] += r[i] * waarden[k];
    }
  });
  for (let i = 0; i < n; i++) {
    a[i][i] += 1e-6;
    for (let k = i + 1; k < n; k++) {
      const f = a[k][i] / a[i][i];
      for (let j = i; j <= n; j++) a[k][j] -= f * a[i][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = a[i][n];
    for (let j = i + 1; j < n; j++) s -= a[i][j] * x[j];
    x[i] = s / a[i][i];
  }
  return x;
}

// Vlak (licht gebogen in de lengterichting) door de DSM-metingen op het dek.
// Auto's, bomen en gaten worden als uitschieters weggelaten.
function pasDek(ringen, dsmOp) {
  const xs = ringen[0].map(p => p[0]), ys = ringen[0].map(p => p[1]);
  const punten = [];
  for (let stap = 1.5; stap >= 0.5 && punten.length < 12; stap /= 2) {
    punten.length = 0;
    for (let x = Math.min(...xs) + stap / 2; x < Math.max(...xs); x += stap) {
      for (let y = Math.min(...ys) + stap / 2; y < Math.max(...ys); y += stap) {
        if (binnen(x, y, ringen)) punten.push([x, y, dsmOp(x, y)]);
      }
    }
  }
  if (punten.length < 4) return null;
  const mx = punten.reduce((s, p) => s + p[0], 0) / punten.length;
  const my = punten.reduce((s, p) => s + p[1], 0) / punten.length;
  let xx = 0, xy = 0, yy = 0;
  for (const [x, y] of punten) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; }
  const hoek = Math.atan2(2 * xy, xx - yy) / 2, c = Math.cos(hoek), s = Math.sin(hoek);
  const uv = (x, y) => [((x - mx) * c + (y - my) * s) / 50, ((y - my) * c - (x - mx) * s) / 50];
  const basis = ([u, v]) => [1, u, u * u, v];
  const mediaan = a => [...a].sort((p, q) => p - q)[a.length >> 1];
  let coef = [mediaan(punten.map(p => p[2])), 0, 0, 0];
  const waarde = (x, y) => basis(uv(x, y)).reduce((som, b, i) => som + b * coef[i], 0);
  let goed = punten;
  for (let ronde = 0; ronde < 5; ronde++) {
    if (goed.length >= 4) coef = losOp(goed.map(p => basis(uv(p[0], p[1]))), goed.map(p => p[2]));
    const rest = punten.map(p => Math.abs(p[2] - waarde(p[0], p[1])));
    const grens = Math.max(0.3, mediaan(rest) * 2);
    goed = punten.filter((p, i) => rest[i] <= grens);
  }
  return { waarde, punten: goed, uv };
}

// Lineair tussen de maaiveldhoogtes aan beide uiteinden van een lijn.
function pasLijn(lijn, grond) {
  const lengtes = [0];
  for (let i = 1; i < lijn.length; i++) lengtes.push(lengtes[i - 1] + Math.hypot(lijn[i][0] - lijn[i - 1][0], lijn[i][1] - lijn[i - 1][1]));
  const totaal = lengtes.at(-1) || 1;
  const a = grond(...lijn[0]), b = grond(...lijn.at(-1));
  return {
    waarde: (x, y) => {
      let beste = Infinity, t = 0;
      for (let i = 1; i < lijn.length; i++) {
        const [px, py] = lijn[i - 1], dx = lijn[i][0] - px, dy = lijn[i][1] - py;
        const f = Math.min(1, Math.max(0, ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(x - px - dx * f, y - py - dy * f);
        if (d < beste) { beste = d; t = (lengtes[i - 1] + f * (lengtes[i] - lengtes[i - 1])) / totaal; }
      }
      return a + (b - a) * t + 0.25;
    }
  };
}

export function maakBruggen(data, velden, rasters, factor, textuur) {
  const groep = new THREE.Group();
  groep.name = 'Bruggen';
  const h = data.maat / 2;
  const boven = [], beton = [], uvBoven = [];
  // hoogtes zonder versterking, t.o.v. NAP
  const dsmOp = (x, y) => {
    const dtm = velden.bemonster(data.dtm, x, -y);
    return velden.bemonster(data.dsm, x, -y) - dtm + dtm / factor;
  };
  const maaiveld = (x, y) => velden.hoogteOp(x, -y);
  const punt = (lijst, x, hoogte, y) => lijst.push(x, hoogte, -y);
  const pijlers = [];

  for (const brug of data.bruggen ?? []) {
    const ringen = brug.ringen.map(r => knip(r, h)).filter(r => r.length >= 3);
    if (!ringen.length) continue;
    const vorm = brug.soort === 'lijn'
      ? pasLijn(brug.lijn, (x, y) => maaiveld(x, y) / factor + velden.basis / factor)
      : pasDek(ringen, dsmOp);
    if (!vorm) continue;
    const extra = brug.soort === 'weg' ? 0.2 : 0.14;
    const top = (x, y) => Math.max(vorm.waarde(x, y) * factor - velden.basis, maaiveld(x, y)) + extra;
    const dikte = DIKTE[brug.soort];

    for (const stuk of verdeelInVakken(ringen, h, 5)) {
      const [buiten, ...gaten] = stuk.map(r => r.map(([x, y]) => new THREE.Vector2(x, y)));
      const alle = [buiten, ...gaten].flat();
      for (const driehoek of THREE.ShapeUtils.triangulateShape(buiten, gaten)) {
        let [a, b, c] = driehoek.map(i => alle[i]);
        // tegen de klok in (x oost, y noord) = bovenkant omhoog
        if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0) [b, c] = [c, b];
        for (const p of [a, b, c]) {
          punt(boven, p.x, top(p.x, p.y), p.y);
          uvBoven.push(p.x / data.maat + 0.5, p.y / data.maat + 0.5);
        }
        for (const p of [a, c, b]) punt(beton, p.x, top(p.x, p.y) - dikte, p.y);
      }
    }
    for (const ring of ringen) {
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
        for (let k = 0; k < n; k++) {
          const px = ax + (bx - ax) * k / n, py = ay + (by - ay) * k / n;
          const qx = ax + (bx - ax) * (k + 1) / n, qy = ay + (by - ay) * (k + 1) / n;
          const p = top(px, py), q = top(qx, qy);
          for (const [x, y, z] of [[px, p, py], [qx, q, qy], [qx, q - dikte, qy], [px, p, py], [qx, q - dikte, qy], [px, p - dikte, py]]) {
            punt(beton, x, y, z);
          }
        }
      }
    }

    // pijlers onder hoge dekken, niet in water of op een weg of spoor eronder
    if (brug.soort !== 'dek') continue;
    const vakken = new Map();
    for (const p of vorm.punten) {
      const vak = Math.round(vorm.uv(p[0], p[1])[0] * 50 / 18);
      if (!vakken.has(vak)) vakken.set(vak, []);
      vakken.get(vak).push(p);
    }
    for (const groepje of vakken.values()) {
      const x = groepje.reduce((s, p) => s + p[0], 0) / groepje.length;
      const y = groepje.reduce((s, p) => s + p[1], 0) / groepje.length;
      const onder = top(x, y) - dikte, grond = maaiveld(x, y);
      const k = rasters.klasseOp(x, -y);
      if (onder - grond > 2 && binnen(x, y, ringen) && !rasters.verkeerOfWater(k)) pijlers.push({ x, y, grond, hoog: onder - grond });
    }
  }
  if (!boven.length) return groep;

  const maakMesh = (posities, materiaal, uv) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posities, 3));
    if (uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, materiaal);
    mesh.castShadow = mesh.receiveShadow = true;
    groep.add(mesh);
  };
  const wegdek = data.bron === 'europa'
    ? new THREE.MeshStandardMaterial({ color: '#55585c', roughness: 0.95 })
    : new THREE.MeshStandardMaterial({ map: textuur, roughness: 0.95 });
  const betonMat = new THREE.MeshStandardMaterial({ color: '#9d9a93', roughness: 0.9, side: THREE.DoubleSide });
  maakMesh(boven, wegdek, uvBoven);
  maakMesh(beton, betonMat);

  if (pijlers.length) {
    const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 0.6, 1, 10), betonMat, pijlers.length);
    const m = new THREE.Matrix4();
    pijlers.forEach((p, i) => {
      mesh.setMatrixAt(i, m.makeScale(1, p.hoog, 1).setPosition(p.x, p.grond + p.hoog / 2, -p.y));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    groep.add(mesh);
  }
  return groep;
}
