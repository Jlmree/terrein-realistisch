// Gebouwen: 3DBAG LoD2.2 (of geëxtrudeerde BAG-contouren) met muur-, dak- en raammaterialen.
import * as THREE from 'three';
import { baksteen, dakpannen, platdak, toeval } from './texturen.js';

const MUREN = ['#a8583c', '#9a4a36', '#b9734d', '#8d5443', '#c29a72', '#a9684b', '#d8cfc0', '#7d4535'];
const DAKEN = ['#8f4a35', '#a2563a', '#3d3f45', '#4a4c52', '#6b3b30', '#34363b'];

export const nachtUniform = { value: 0 }; // 0 = dag, 1 = nacht

// Ramen worden in de shader getekend op basis van UV (meters langs de muur, meters boven maaiveld).
function muurMateriaal() {
  const m = new THREE.MeshStandardMaterial({ map: baksteen(), vertexColors: true, roughness: 0.88 });
  m.onBeforeCompile = sh => {
    sh.uniforms.nacht = nachtUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 wand;\nvarying vec3 vWand;\nvarying vec2 vMeter;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWand = wand;\nvMeter = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float nacht;
        varying vec3 vWand;
        varying vec2 vMeter;
        float ruis(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float raam = 0.0; float kozijn = 0.0; float licht = 0.0;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float lengte = vWand.x, hoog = vWand.y;
          float kolommen = floor((lengte - 0.6) / 2.4);
          if (kolommen >= 1.0 && hoog > 2.3) {
            float marge = (lengte - kolommen * 2.4) * 0.5;
            vec2 p = vec2(vMeter.x - marge, vMeter.y - 0.85);
            vec2 cel = floor(p / vec2(2.4, 2.8));
            vec2 q = p - cel * vec2(2.4, 2.8) - vec2(0.6, 0.0);
            float binnen = step(0.0, p.x) * step(p.x, kolommen * 2.4) * step(0.0, p.y) * step(cel.y * 2.8 + 2.2, hoog);
            float buiten = step(0.0, q.x) * step(q.x, 1.2) * step(0.0, q.y) * step(q.y, 1.3);
            float glas = step(0.08, q.x) * step(q.x, 1.12) * step(0.08, q.y) * step(q.y, 1.22) * step(0.04, abs(q.x - 0.6));
            kozijn = binnen * buiten * (1.0 - glas);
            raam = binnen * buiten * glas;
            float kans = ruis(cel + vec2(vWand.z * 91.0, vWand.z * 17.0));
            licht = raam * step(0.62, kans) * (0.6 + 0.6 * ruis(cel.yx + vWand.z));
          }
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75), kozijn);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.045, 0.06), raam);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.08, raam);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.4, raam);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.66, 0.3) * licht * nacht * 2.2;');
  };
  m.name = 'Muur';
  return m;
}

class Verzameling {
  pos = []; nor = []; uv = []; kleur = []; wand = [];
  driehoek(p, n, uv, k, wand) {
    for (let i = 0; i < 3; i++) {
      this.pos.push(p[i].x, p[i].y, p[i].z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(uv[i][0], uv[i][1]);
      this.kleur.push(k.r, k.g, k.b);
      if (wand) this.wand.push(...wand);
    }
  }
  mesh(materiaal, naam) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.kleur, 3));
    if (this.wand.length) g.setAttribute('wand', new THREE.Float32BufferAttribute(this.wand, 3));
    const m = new THREE.Mesh(g, materiaal);
    m.name = naam;
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

// Vlak (buitenring + gaten) trianguleren in zijn eigen vlak. Ringen zijn lijsten Vector3.
function trianguleer(ringen) {
  const n = new THREE.Vector3();
  const buiten = ringen[0];
  for (let i = 0; i < buiten.length; i++) {
    const a = buiten[i], b = buiten[(i + 1) % buiten.length];
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  if (n.lengthSq() < 1e-8) return null;
  n.normalize();
  const t = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize();
  const b = new THREE.Vector3().crossVectors(n, t);
  const vlak = ringen.map(r => r.map(p => new THREE.Vector2(p.dot(t), p.dot(b))));
  const punten = ringen.flat();
  const driehoeken = THREE.ShapeUtils.triangulateShape(vlak[0], vlak.slice(1));
  return {
    n,
    driehoeken: driehoeken.map(([i, j, k]) => {
      const p = [punten[i], punten[j], punten[k]];
      const kruis = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0]));
      return kruis.dot(n) < 0 ? [p[0], p[2], p[1]] : p;
    })
  };
}

function voegVlakToe(doel, ringen, isDak, pandInfo) {
  const t = trianguleer(ringen);
  if (!t) return;
  const { n, driehoeken } = t;
  if (!isDak && Math.abs(n.y) < 0.5) {
    // muur: u langs de muur, v boven maaiveld
    const langs = new THREE.Vector3(n.z, 0, -n.x).normalize();
    let u0 = Infinity, u1 = -Infinity, top = -Infinity;
    for (const p of ringen[0]) {
      const u = p.dot(langs);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      top = Math.max(top, p.y);
    }
    const wand = [u1 - u0, pandInfo.woonhuis ? top - pandInfo.grond : 0, pandInfo.zaad];
    for (const d of driehoeken) {
      doel.muur.driehoek(d, n, d.map(p => [p.dot(langs) - u0, p.y - pandInfo.grond]), pandInfo.muurKleur, wand);
    }
  } else {
    const langs = Math.hypot(n.x, n.z) > 0.05 ? new THREE.Vector3(n.z, 0, -n.x).normalize() : new THREE.Vector3(1, 0, 0);
    const op = new THREE.Vector3().crossVectors(n, langs);
    const plat = n.y > 0.95;
    for (const d of driehoeken) {
      (plat ? doel.plat : doel.pannen).driehoek(d, n, d.map(p => [p.dot(langs), p.dot(op)]), plat ? pandInfo.platKleur : pandInfo.dakKleur);
    }
  }
}

function pandInfo(zaad, grond, grondOpp, hoogte) {
  const r = toeval(zaad);
  const kies = lijst => new THREE.Color(lijst[Math.floor(r() * lijst.length)]);
  const woonhuis = (grondOpp ?? 100) > 40 && hoogte > 2.8;
  return {
    grond, woonhuis, zaad: r(),
    muurKleur: kies(MUREN),
    dakKleur: kies(DAKEN),
    platKleur: new THREE.Color().setScalar(0.12 + r() * 0.25)
  };
}

const zaadVan = id => [...String(id)].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0) | 0, 7);

function zadeldak(doel, ring, grond, hoogte, info) {
  const opp = Math.abs(THREE.ShapeUtils.area(ring));
  if (opp > 650 || opp < 25 || hoogte > 16) return false;
  // kleinste omsluitende rechthoek
  let beste = null;
  for (let i = 0; i < ring.length; i++) {
    const u = ring[(i + 1) % ring.length].clone().sub(ring[i]).normalize();
    const v = new THREE.Vector2(-u.y, u.x);
    const a = ring.map(p => p.dot(u)), b = ring.map(p => p.dot(v));
    const r = { u, v, a0: Math.min(...a), a1: Math.max(...a), b0: Math.min(...b), b1: Math.max(...b) };
    r.opp = (r.a1 - r.a0) * (r.b1 - r.b0);
    if (!beste || r.opp < beste.opp) beste = r;
  }
  if (!beste || opp / beste.opp < 0.72) return false;
  let { u, v, a0, a1, b0, b1 } = beste;
  if (a1 - a0 < b1 - b0) [u, v, a0, a1, b0, b1] = [v, u.clone().negate(), b0, b1, -a1, -a0];
  const breed = b1 - b0;
  if (breed > 17) return false;
  const goot = grond + Math.max(2.4, Math.min(hoogte - 1.5, 11));
  const nok = goot + breed * 0.38;
  const punt = (a, b, y) => new THREE.Vector3(u.x * a + v.x * b, y, u.y * a + v.y * b);
  const bm = (b0 + b1) / 2;
  // normaal van de ring hangt af van de draairichting van (u, v) in het (x, z)-vlak
  const om = u.x * v.y - u.y * v.x > 0;
  const vlak = (punten, dak) => voegVlakToe(doel, [om ? punten.reverse() : punten], dak, info);
  const zijde = (p, q) => vlak([punt(p[0], p[1], grond), punt(q[0], q[1], grond), punt(q[0], q[1], goot), punt(p[0], p[1], goot)], false);
  zijde([a1, b0], [a0, b0]);
  zijde([a0, b1], [a1, b1]);
  zijde([a0, b0], [a0, b1]);
  zijde([a1, b1], [a1, b0]);
  for (const [a, p, q] of [[a0, b0, b1], [a1, b1, b0]]) vlak([punt(a, p, goot), punt(a, q, goot), punt(a, bm, nok)], false);
  vlak([punt(a1, b0, goot), punt(a0, b0, goot), punt(a0, bm, nok), punt(a1, bm, nok)], true);
  vlak([punt(a0, b1, goot), punt(a1, b1, goot), punt(a1, bm, nok), punt(a0, bm, nok)], true);
  return true;
}

export function maakGebouwen(data, velden) {
  const doel = { muur: new Verzameling(), pannen: new Verzameling(), plat: new Verzameling() };
  const contouren = [];
  const { basis } = velden;

  for (const pand of data.gebouwen.lod22 ?? []) {
    const v = pand.verts;
    let mx = 0, my = 0;
    for (let i = 0; i < v.length; i += 3) { mx += v[i]; my += v[i + 1]; }
    if (Math.max(Math.abs(mx), Math.abs(my)) / (v.length / 3) > velden.maat / 2) continue; // buiten het kader
    const punt = i => new THREE.Vector3(v[i * 3], v[i * 3 + 2] - basis, -v[i * 3 + 1]);
    let top = -Infinity, onder = Infinity;
    for (let i = 2; i < v.length; i += 3) { top = Math.max(top, v[i]); onder = Math.min(onder, v[i]); }
    const grond = (pand.maaiveld ?? onder) - basis;
    const info = pandInfo(zaadVan(pand.id), grond, pand.grondOpp, top - basis - grond);
    for (const vlak of pand.vlakken) {
      voegVlakToe(doel, vlak.ringen.map(r => r.map(punt)), vlak.dak, info);
    }
  }

  // Terugval: contouren extruderen, hoogte = mediaan van (DSM - maaiveld) binnen het pand.
  for (const pand of data.gebouwen.footprints ?? []) {
    const ring = pand.ringen[0].slice(0, -1).map(([x, y]) => new THREE.Vector2(x, -y));
    if (ring.length < 3 || ring.some(p => Math.abs(p.x) > velden.maat / 2 || Math.abs(p.y) > velden.maat / 2)) continue;
    const midden = ring.reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(ring.length);
    const hoogtes = [];
    for (let i = 0; i <= ring.length; i++) {
      const p = i < ring.length ? ring[i].clone().lerp(midden, 0.3) : midden;
      const h = velden.bemonster(data.dsm, p.x, p.y) - velden.bemonster(data.dtm, p.x, p.y);
      if (h > 1.5) hoogtes.push(h);
    }
    hoogtes.sort((a, b) => a - b);
    const hoogte = pand.hoogte ?? (hoogtes.length ? hoogtes[hoogtes.length >> 1] : 3.5);
    const grond = Math.min(...ring.map(p => velden.hoogteOp(p.x, p.y)));
    const info = pandInfo(zaadVan(pand.id), grond, 100, hoogte);
    // buiten Nederland zijn platte daken niet bekend: warmere tinten dan bitumen
    if (pand.hoogte !== undefined) info.platKleur.multiply(new THREE.Color(1.5, 1.2, 0.95));
    // rond de Middellandse Zee: lichte gevels en terracotta daken
    if (pand.hoogte !== undefined && data.lat < 44.5) {
      const r = toeval(zaadVan(pand.id) + 1);
      info.dakKleur.set(['#b5603c', '#a9502f', '#c0714a', '#9c4c32'][Math.floor(r() * 4)]);
      info.muurKleur.set(['#e8dcc4', '#d9c7a3', '#efe6d6', '#cfae8a'][Math.floor(r() * 4)]);
      info.platKleur.set('#a9947c');
    }
    if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
    // kleine, rechthoekige panden zonder dakgegevens krijgen een zadeldak
    if (pand.hoogte !== undefined && zadeldak(doel, ring, grond, hoogte, info)) continue;
    // muren: in (x, z) is de ring tegen de klok in; van b naar a geeft de normaal naar buiten
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      voegVlakToe(doel, [[
        new THREE.Vector3(a.x, grond, a.y), new THREE.Vector3(b.x, grond, b.y),
        new THREE.Vector3(b.x, grond + hoogte, b.y), new THREE.Vector3(a.x, grond + hoogte, a.y)
      ]], false, info);
    }
    voegVlakToe(doel, [ring.map(p => new THREE.Vector3(p.x, grond + hoogte, p.y)).reverse()], true, info);
    contouren.push(ring);
  }

  const groep = new THREE.Group();
  groep.name = 'Gebouwen';
  const meshes = [
    doel.muur.mesh(muurMateriaal(), 'Muren'),
    doel.pannen.mesh(new THREE.MeshStandardMaterial({ map: dakpannen(), vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), 'Pannendaken'),
    doel.plat.mesh(new THREE.MeshStandardMaterial({ map: platdak(), vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), 'Platte daken')
  ];
  for (const m of meshes) if (m) groep.add(m);
  return groep;
}
