// Stap 3: bomen, struiken, riet en gras plaatsen met InstancedMesh.
import * as THREE from 'three';
import { ID } from './klassen.js';
import { loofboom, naaldboom, struik, pol, plantMateriaal } from './planten.js';
import { toeval } from './texturen.js';

const MAX_BOMEN = { laag: 3000, middel: 5000, hoog: 16000 };
const DETAIL = { laag: 0.25, middel: 0.4, hoog: 1 };
// tot deze afstand (m) het gedetailleerde model, daarbuiten een eenvoudig model
const LOD_AFSTAND = { laag: 70, middel: 130, hoog: 350 };

// Instanties in vakken verdelen zodat buiten beeld niets getekend wordt.
export function verdeel(punten, geo, materiaal, maat, { vakken = 4, schaduw = true, naam } = {}) {
  const groep = new THREE.Group();
  groep.name = naam;
  const bakken = new Map();
  for (const p of punten) {
    const k = Math.min(vakken - 1, Math.floor((p.x / maat + 0.5) * vakken)) + vakken * Math.min(vakken - 1, Math.floor((p.z / maat + 0.5) * vakken));
    if (!bakken.has(k)) bakken.set(k, []);
    bakken.get(k).push(p);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), as = new THREE.Vector3(0, 1, 0);
  const plek = new THREE.Vector3(), schaal = new THREE.Vector3();
  for (const lijst of bakken.values()) {
    const mesh = new THREE.InstancedMesh(geo, materiaal, lijst.length);
    lijst.forEach((p, i) => {
      q.setFromAxisAngle(as, p.draai);
      mesh.setMatrixAt(i, m.compose(plek.set(p.x, p.y, p.z), q, schaal.set(p.b, p.h, p.b)));
      mesh.setColorAt(i, p.kleur);
    });
    mesh.castShadow = schaduw;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    groep.add(mesh);
  }
  return groep;
}

// Kleurvariatie (als vermenigvuldiging op de vertexkleur)
function tint(r, herfst = 0) {
  const k = new THREE.Color().setRGB(0.82 + r() * 0.36, 0.85 + r() * 0.3, 0.8 + r() * 0.3, THREE.LinearSRGBColorSpace);
  if (r() < herfst) k.r *= 1.35;
  return k;
}

export function zoekBomen(data, velden, rasters, q) {
  const { maat, n, dsm, dtm } = data;
  const h = maat / 2;
  const r = toeval(1234);
  const chm = (x, z) => velden.bemonster(dsm, x, z) - velden.bemonster(dtm, x, z);
  const bomen = [];
  const voeg = (soort, x, z, hoogte) => bomen.push({
    soort, x, z, y: velden.hoogteOp(x, z) - 0.05, h: hoogte,
    b: hoogte * (soort === 'struik' ? 0.8 + r() * 0.6 : 0.8 + r() * 0.35),
    draai: r() * Math.PI * 2, kleur: tint(r, soort === 'loof' ? 0.04 : 0)
  });

  // in het hoge noorden en de bergen vooral naaldbos
  const gemiddeld = dtm.reduce((s, v) => s + v, 0) / dtm.length;
  const naaldKans = data.lat > 59 || gemiddeld > 1100 ? 0.9 : gemiddeld > 600 ? 0.7 : 0.45;

  // zonder boommetingen: hier en daar een tuinboom
  if (data.bron === 'europa') {
    for (let z = -h + 6; z < h; z += 12) {
      for (let x = -h + 6; x < h; x += 12) {
        const px = x + (r() - 0.5) * 9, pz = z + (r() - 0.5) * 9;
        if (r() > 0.3 || rasters.klasseOp(px, pz) !== ID.erf || rasters.bebouwd(px, pz, 2.5)) continue;
        voeg('loof', px, pz, 3.5 + r() * 5);
      }
    }
  }

  // 1. Bos, struweel en boomteelt volgens de BGT
  const bos = {
    [ID.loofbos]: { afstand: 5.2 }, [ID.naaldbos]: { afstand: 4.4 }, [ID.gemengdbos]: { afstand: 4.8 },
    [ID.struiken]: { afstand: 2.6 }, [ID.boomteelt]: { afstand: 4 }
  };
  for (const [id, { afstand }] of Object.entries(bos)) {
    const klasse = Number(id);
    const rij = klasse === ID.boomteelt;
    for (let z = -h + afstand / 2; z < h; z += afstand) {
      for (let x = -h + afstand / 2; x < h; x += afstand) {
        const px = x + (rij ? 0 : (r() - 0.5) * afstand * 0.85);
        const pz = z + (rij ? 0 : (r() - 0.5) * afstand * 0.85);
        if (rasters.klasseOp(px, pz) !== klasse || rasters.bebouwd(px, pz, 1)) continue;
        const gemeten = chm(px, pz);
        if (klasse === ID.struiken) voeg('struik', px, pz, THREE.MathUtils.clamp(gemeten, 1.2, 3.5) * (0.7 + r() * 0.5));
        else if (rij) voeg('loof', px, pz, 2.5 + r());
        else {
          const soort = klasse === ID.naaldbos ? 'naald' : klasse === ID.loofbos ? 'loof' : r() < naaldKans ? 'naald' : 'loof';
          // AHN is in de winter gevlogen: lage waarden betekenen niet altijd "geen boom"
          const hoogte = gemeten > 5 ? gemeten * (0.9 + r() * 0.15) : 6 + r() * 7;
          voeg(soort, px, pz, Math.min(hoogte, 32));
          if (r() < 0.25) voeg('struik', px + 1.5, pz + 1, 1 + r() * 1.5);
        }
      }
    }
  }

  // 2. Losse bomen: lokale toppen in (DSM - DTM) buiten bebouwing, water en bos
  const cel = maat / n;
  const straal = Math.max(1, Math.round(2.8 / cel));
  const nietHier = new Set([ID.loofbos, ID.naaldbos, ID.gemengdbos, ID.boomteelt, ID.water]);
  const hoogte = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) hoogte[i] = dsm[i] - dtm[i];
  const gevonden = [];
  for (let j = straal; j < n - straal; j++) {
    for (let i = straal; i < n - straal; i++) {
      const v = hoogte[j * n + i];
      if (v < 3.5 || v > 38) continue;
      let top = true;
      for (let dj = -straal; dj <= straal && top; dj++) {
        for (let di = -straal; di <= straal; di++) {
          if (hoogte[(j + dj) * n + i + di] > v) { top = false; break; }
        }
      }
      if (!top) continue;
      const x = (i + 0.5) * cel - h, z = (j + 0.5) * cel - h;
      if (nietHier.has(rasters.klasseOp(x, z)) || rasters.bebouwd(x, z, 2)) continue;
      if (gevonden.some(g => Math.abs(g.x - x) < 3 && Math.abs(g.z - z) < 3)) continue;
      gevonden.push({ x, z, v });
    }
  }
  for (const { x, z, v } of gevonden) voeg(r() < 0.1 ? 'naald' : 'loof', x, z, v * 1.05);

  // uitdunnen als het er te veel worden
  const max = MAX_BOMEN[q];
  if (bomen.length > max) {
    for (let i = bomen.length - 1; i > 0; i--) {
      const k = Math.floor(r() * (i + 1));
      [bomen[i], bomen[k]] = [bomen[k], bomen[i]];
    }
    const groter = Math.min(1.35, Math.sqrt(bomen.length / max));
    bomen.length = max;
    for (const b of bomen) b.b *= groter;
  }
  return bomen;
}

export function maakBomen(data, velden, rasters, kwaliteit) {
  const bomen = zoekBomen(data, velden, rasters, kwaliteit);
  const detail = DETAIL[kwaliteit];
  const groep = new THREE.Group();
  groep.name = 'Bomen';
  const materiaal = plantMateriaal('Blad');
  const modellen = {
    loof: [loofboom(1, detail), loofboom(2, detail), loofboom(3, detail)],
    naald: [naaldboom(4, detail), naaldboom(5, detail)],
    struik: [struik(6, detail)]
  };
  const ver = { loof: loofboom(1, 0.09), naald: naaldboom(4, 0.15), struik: struik(6, 0.12) };
  const paren = [];
  const vakken = data.maat > 600 ? 6 : 4;
  for (const [soort, geos] of Object.entries(modellen)) {
    geos.forEach((geo, v) => {
      const lijst = bomen.filter((b, i) => b.soort === soort && i % geos.length === v);
      if (!lijst.length) return;
      const dichtbij = verdeel(lijst, geo, materiaal, data.maat, { vakken, naam: `${soort}-${v}` });
      const veraf = verdeel(lijst, ver[soort], materiaal, data.maat, { vakken, naam: `${soort}-${v}-ver` });
      veraf.userData.nietExporteren = true;
      dichtbij.children.forEach((mesh, i) => paren.push([mesh, veraf.children[i]]));
      groep.add(dichtbij, veraf);
    });
  }
  groep.userData.aantal = bomen.length;
  groep.userData.werkBij = camera => {
    for (const [dichtbij, veraf] of paren) {
      const bol = dichtbij.boundingSphere;
      const nabij = camera.distanceTo(bol.center) - bol.radius < LOD_AFSTAND[kwaliteit];
      dichtbij.visible = nabij;
      veraf.visible = !nabij;
    }
  };
  return groep;
}

export function maakRiet(data, velden, rasters, water, q) {
  const r = toeval(77), punten = [];
  const max = Math.round(9000 * q);
  const nat = new Set([ID.water, ID.asfalt, ID.klinkers, ID.erf, ID.grind]);
  for (const w of water) {
    if (w.soort === 'zee' || w.volg) continue;
    for (const ring of w.ringen) {
      for (let i = 0; i < ring.length && punten.length < max; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        // afknipranden langs het kader overslaan
        const h = data.maat / 2 - 0.1;
        if ([0, 1].some(k => Math.abs(a[k]) > h && Math.abs(b[k]) > h)) continue;
        const lengte = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = 0; s < lengte; s += 0.6 / q) {
          // riet groeit in plukken
          const t = s / lengte;
          const x = a[0] + (b[0] - a[0]) * t + (r() - 0.5) * 0.7;
          const z = -(a[1] + (b[1] - a[1]) * t) + (r() - 0.5) * 0.7;
          if (Math.sin(x * 0.23) + Math.sin(z * 0.31) < 0.2) continue;
          if (rasters.bebouwd(x, z) || (nat.has(rasters.klasseOp(x, z)) && rasters.klasseOp(x, z) !== ID.water)) continue;
          const hoogte = 0.7 + r() * 0.8;
          punten.push({ x, z, y: Math.max(velden.hoogteOp(x, z), w.peil - velden.basis) - 0.1, h: hoogte, b: hoogte * 0.6, draai: r() * 6.3, kleur: tint(r) });
        }
      }
    }
  }
  // riet- en moerasvlakken
  for (let i = 0; i < data.maat * data.maat / 3 && punten.length < max * 1.6; i++) {
    const x = (r() - 0.5) * data.maat, z = (r() - 0.5) * data.maat;
    if (rasters.klasseOp(x, z) !== ID.riet) continue;
    const hoogte = 0.8 + r() * 0.9;
    punten.push({ x, z, y: velden.hoogteOp(x, z) - 0.05, h: hoogte, b: hoogte * 0.7, draai: r() * 6.3, kleur: tint(r) });
  }
  return verdeel(punten, pol(8, 14, 0.3, 0.014, '#4c5524', '#b3a460'), plantMateriaal('Riet'), data.maat, { schaduw: false, naam: 'Riet' });
}

// Grasplukjes en heide rond de camera (worden meegeschoven).
export function maakGras(velden, rasters, fotoPixel, kwaliteit) {
  const straal = 24 + 16 * kwaliteit;
  const afstand = kwaliteit >= 1 ? 0.45 : 0.62;
  const max = Math.ceil(Math.PI * (straal / afstand) ** 2);
  const materiaal = plantMateriaal('Gras');
  const gras = new THREE.InstancedMesh(pol(9, 9, 0.35, 0.03, '#5d7032', '#aebc62'), materiaal, max);
  const heide = new THREE.InstancedMesh(pol(10, 16, 0.45, 0.04, '#4a3a2c', '#9a5f86'), materiaal, max);
  const groep = new THREE.Group();
  groep.name = 'Gras';
  groep.userData.nietExporteren = true;
  for (const m of [gras, heide]) {
    m.count = 0;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    groep.add(m);
  }
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), as = new THREE.Vector3(0, 1, 0);
  const plek = new THREE.Vector3(), schaal = new THREE.Vector3(), kleur = new THREE.Color();
  const ruis = (i, j, k) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  let cx = Infinity, cz = Infinity;

  function werkBij(x, z, zichtbaar) {
    groep.visible = zichtbaar;
    if (!zichtbaar || Math.hypot(x - cx, z - cz) < 5) return;
    cx = x;
    cz = z;
    let ng = 0, nh = 0;
    const h = velden.maat / 2;
    for (let j = Math.floor((z - straal) / afstand); j <= (z + straal) / afstand; j++) {
      for (let i = Math.floor((x - straal) / afstand); i <= (x + straal) / afstand; i++) {
        const px = (i + ruis(i, j, 1)) * afstand, pz = (j + ruis(i, j, 2)) * afstand;
        const d = Math.hypot(px - x, pz - z);
        if (d > straal || Math.abs(px) > h || Math.abs(pz) > h) continue;
        const k = rasters.klasseOp(px, pz);
        const isHeide = k === ID.heide;
        const isBos = k === ID.loofbos || k === ID.naaldbos || k === ID.gemengdbos;
        if (!isHeide && k !== ID.gras && !(isBos && ruis(i, j, 7) < 0.25)) continue;
        if (rasters.bebouwd(px, pz)) continue;
        // naar de rand toe kleiner, zodat de overgang niet opvalt
        const rand = Math.min(1, (straal - d) / (straal * 0.3));
        const hoogte = (isHeide ? 0.22 + ruis(i, j, 3) * 0.2 : 0.07 + ruis(i, j, 3) * 0.13) * rand;
        q.setFromAxisAngle(as, ruis(i, j, 4) * 6.3);
        const breed = (isHeide ? 0.45 : 0.4) * (0.7 + ruis(i, j, 5) * 0.6) * rand;
        mat.compose(plek.set(px, velden.hoogteOp(px, pz) - 0.01, pz), q, schaal.set(breed, hoogte, breed));
        // kleur trekt naar de luchtfoto
        const [fr, fg, fb] = fotoPixel(px, pz);
        const v = 0.85 + ruis(i, j, 6) * 0.3;
        kleur.setRGB(fr, fg, fb, THREE.SRGBColorSpace).multiplyScalar(3.2);
        kleur.setRGB((kleur.r * 0.5 + 0.5) * v, (kleur.g * 0.5 + 0.5) * v, (kleur.b * 0.4 + 0.5) * v);
        const doel = isHeide ? heide : gras;
        const nr = isHeide ? nh++ : ng++;
        if (nr >= max) continue;
        doel.setMatrixAt(nr, mat);
        doel.setColorAt(nr, kleur);
      }
    }
    gras.count = Math.min(ng, max);
    heide.count = Math.min(nh, max);
    for (const m of [gras, heide]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }
  return { groep, werkBij };
}
