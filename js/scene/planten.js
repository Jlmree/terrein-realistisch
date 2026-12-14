// Procedurele modellen voor bomen, struiken, riet en gras. Hoogte 1, voet op y = 0.
import * as THREE from 'three';
import { toeval } from './texturen.js';

class Bouwer {
  pos = []; nor = []; col = [];
  tri(a, b, c, na, nb, nc, ka, kb = ka, kc = ka) {
    for (const [p, n, k] of [[a, na, ka], [b, nb, kb], [c, nc, kc]]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(k.r, k.g, k.b);
    }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const K = hex => new THREE.Color(hex);

function tak(b, van, naar, r0, r1, kleur, zijden = 5) {
  const as = naar.clone().sub(van).normalize();
  const u = V(1, 0, 0).cross(as).lengthSq() > 0.01 ? V(1, 0, 0).cross(as).normalize() : V(0, 0, 1).cross(as).normalize();
  const w = as.clone().cross(u);
  for (let i = 0; i < zijden; i++) {
    const n = [i, i + 1].map(k => {
      const h = k / zijden * Math.PI * 2;
      return u.clone().multiplyScalar(Math.cos(h)).addScaledVector(w, Math.sin(h));
    });
    const a = van.clone().addScaledVector(n[0], r0), bb = van.clone().addScaledVector(n[1], r0);
    const c = naar.clone().addScaledVector(n[0], r1), d = naar.clone().addScaledVector(n[1], r1);
    b.tri(a, bb, c, n[0], n[1], n[0], kleur);
    b.tri(bb, d, c, n[1], n[1], n[0], kleur);
  }
}

// een blaadje (ruit) in een willekeurige stand, met een "bolle" normaal voor zacht licht
function blad(b, p, grootte, normaal, kleur, r) {
  const u = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
  const w = V(r() - 0.5, r() - 0.5, r() - 0.5).cross(u).normalize();
  const a = p.clone().addScaledVector(u, grootte), c = p.clone().addScaledVector(u, -grootte);
  const d = p.clone().addScaledVector(w, grootte * 0.55), e = p.clone().addScaledVector(w, -grootte * 0.55);
  b.tri(a, d, e, normaal, normaal, normaal, kleur);
  b.tri(c, e, d, normaal, normaal, normaal, kleur);
}

function bladkroon(b, r, midden, straal, aantal, grootte, donker, licht) {
  // trossen: eerst een paar kluiten, daarbinnen blaadjes
  const kluiten = Math.max(6, Math.round(aantal / 14));
  const centra = Array.from({ length: kluiten }, () => {
    const d = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(0.45 + r() * 0.5);
    return V(d.x * straal.x, d.y * straal.y, d.z * straal.z).add(midden);
  });
  for (let i = 0; i < aantal; i++) {
    const c = centra[i % kluiten];
    const p = V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(straal.x * 0.75).add(c);
    const n = p.clone().sub(midden).normalize().addScaledVector(c.clone().sub(midden).normalize(), 0.3);
    n.y += 0.25;
    n.normalize();
    const hoog = THREE.MathUtils.clamp((p.y - midden.y) / straal.y * 0.5 + 0.55, 0, 1);
    const kleur = donker.clone().lerp(licht, hoog * (0.6 + r() * 0.4));
    blad(b, p, grootte * (0.7 + r() * 0.6), n, kleur, r);
  }
}

// detail: 0.3 (laag) .. 1 (hoog). Minder blaadjes worden groter, zodat de kroon even vol blijft.
export function loofboom(zaad, detail) {
  const r = toeval(zaad), b = new Bouwer();
  const bast = K('#5b4a39');
  const top = V((r() - 0.5) * 0.04, 0.55, (r() - 0.5) * 0.04);
  tak(b, V(0, -0.02, 0), top, 0.028, 0.014, bast, 6);
  for (let i = 0; i < 5; i++) {
    const h = r() * Math.PI * 2;
    const van = V(0, 0.28 + r() * 0.22, 0);
    tak(b, van, V(Math.cos(h) * 0.2, van.y + 0.18 + r() * 0.14, Math.sin(h) * 0.2), 0.012, 0.003, bast, 4);
  }
  bladkroon(b, r, V(0, 0.66, 0), V(0.3 + r() * 0.06, 0.33, 0.3 + r() * 0.06),
    Math.round(520 * detail), 0.036 / Math.sqrt(detail), K('#2c441a'), K('#7a9a3c'));
  return b.geo();
}

export function naaldboom(zaad, detail) {
  const r = toeval(zaad), b = new Bouwer();
  tak(b, V(0, -0.02, 0), V(0, 0.96, 0), 0.02, 0.003, K('#4d3a2c'), 6);
  const lagen = Math.round(9 + 8 * detail), takken = Math.round(5 + 5 * detail);
  const donker = K('#16301f'), licht = K('#3f6038');
  for (let l = 0; l < lagen; l++) {
    const t = l / lagen;
    const y = 0.16 + 0.82 * t;
    const straal = 0.23 * (1 - t) + 0.035;
    const draai = r() * Math.PI;
    for (let i = 0; i < takken; i++) {
      const h = draai + i / takken * Math.PI * 2 + (r() - 0.5) * 0.3;
      const uit = V(Math.cos(h), 0, Math.sin(h));
      const dwars = V(-uit.z, 0, uit.x).multiplyScalar(straal * (0.36 + 0.15 / Math.max(detail, 0.3)));
      const lengte = straal * (0.85 + r() * 0.3);
      const punt = uit.clone().multiplyScalar(lengte).setY(y - straal * 0.35);
      const half = uit.clone().multiplyScalar(lengte * 0.5).setY(y - straal * 0.1);
      const voet = V(0, y + 0.03, 0);
      const n = uit.clone().setY(1.1).normalize();
      const k = donker.clone().lerp(licht, t * 0.5 + r() * 0.5);
      b.tri(voet, half.clone().add(dwars), punt, n, n, n, donker, k, k);
      b.tri(voet, punt, half.clone().sub(dwars), n, n, n, donker, k, k);
    }
  }
  const top = K('#2f4d2c');
  for (let i = 0; i < 4; i++) {
    const h = i / 4 * Math.PI * 2;
    const n = V(Math.cos(h), 0.4, Math.sin(h)).normalize();
    b.tri(V(Math.cos(h) * 0.03, 0.93, Math.sin(h) * 0.03), V(Math.cos(h + 1.57) * 0.03, 0.93, Math.sin(h + 1.57) * 0.03), V(0, 1.02, 0), n, n, n, top);
  }
  return b.geo();
}

export function struik(zaad, detail) {
  const r = toeval(zaad), b = new Bouwer();
  bladkroon(b, r, V(0, 0.45, 0), V(0.55, 0.48, 0.55), Math.round(220 * detail), 0.085 / Math.sqrt(detail), K('#27391a'), K('#67803a'));
  return b.geo();
}

export function pol(zaad, halmen, spreiding, breedte, onderKleur, bovenKleur) {
  const r = toeval(zaad), b = new Bouwer();
  const onder = K(onderKleur), boven = K(bovenKleur), op = V(0, 1, 0);
  for (let i = 0; i < halmen; i++) {
    const h = r() * Math.PI * 2, a = Math.sqrt(r()) * spreiding;
    const voet = V(Math.cos(h) * a, 0, Math.sin(h) * a);
    const top = voet.clone().add(V((r() - 0.5) * 0.45, 0.6 + r() * 0.4, (r() - 0.5) * 0.45));
    const dwars = V(Math.sin(h), 0, -Math.cos(h)).multiplyScalar(breedte);
    b.tri(voet.clone().sub(dwars), voet.clone().add(dwars), top, op, op, op, onder, onder, boven);
  }
  return b.geo();
}

// materiaal voor alle planten: dubbelzijdig, maar met dezelfde (zachte) normaal aan beide kanten
export function plantMateriaal(naam) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.82, name: naam });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  return m;
}
