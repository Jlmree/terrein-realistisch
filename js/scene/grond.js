// Hoogtes aanpassen (vlakke wegen, waterbodem) en asfalt/zand/klinkers over de luchtfoto leggen.
import * as THREE from 'three';
import { ID, afstandTotRand } from './klassen.js';
import { toeval } from './texturen.js';

// Vierkant kader afknippen (Sutherland-Hodgman); ring = [[x, y], ...]
export function knip(ring, h) {
  let uit = ring;
  for (const [as, teken] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    const invoer = uit;
    uit = [];
    for (let i = 0; i < invoer.length; i++) {
      const a = invoer[i], b = invoer[(i + 1) % invoer.length];
      const ain = a[as] * teken <= h, bin = b[as] * teken <= h;
      if (ain) uit.push(a);
      if (ain !== bin) {
        const t = (h * teken - a[as]) / (b[as] - a[as]);
        uit.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (!uit.length) break;
  }
  return uit;
}

// Knip een polygoon in vakken van 24 m, zodat het wateroppervlak een helling kan volgen.
export function verdeelInVakken(ringen, h, v = 24) {
  const uit = [];
  const xs = ringen[0].map(p => p[0]), ys = ringen[0].map(p => p[1]);
  for (let x = Math.max(-h, Math.floor(Math.min(...xs) / v) * v); x < Math.min(h, Math.max(...xs)); x += v) {
    for (let y = Math.max(-h, Math.floor(Math.min(...ys) / v) * v); y < Math.min(h, Math.max(...ys)); y += v) {
      const x1 = Math.min(x + v, h), y1 = Math.min(y + v, h);
      const mx = (x + x1) / 2, my = (y + y1) / 2, half = Math.max(x1 - x, y1 - y) / 2;
      const stuk = ringen.map(r => knip(r.map(p => [p[0] - mx, p[1] - my]), half).map(p => [p[0] + mx, p[1] + my])).filter(r => r.length >= 3);
      if (stuk.length) uit.push(stuk);
    }
  }
  return uit;
}

// Geeft een aangepaste kopie van het DTM en de waterpartijen met hun peil (NAP).
export function bewerkHoogte(data, rasters, velden) {
  const { n, maat } = data;
  const h = maat / 2;
  const dtm = Float32Array.from(data.dtm);
  const water = [];

  // In Europa volgt het water het terrein (rivieren en beken stromen bergaf).
  const volg = data.bron === 'europa';
  for (const t of data.typen ?? []) {
    if (t.klasse !== 'water') continue;
    if (volg && t.functie !== 'zee' && t.functie !== 'watervlakte') {
      for (const stuk of verdeelInVakken(t.ringen, h)) water.push({ ringen: stuk, soort: 'kalm', volg: true, peil: -1e4 });
      continue;
    }
    const ringen = t.ringen.map(r => knip(r, h)).filter(r => r.length >= 3);
    if (!ringen.length) continue;
    const oever = [];
    for (const [x, y] of ringen[0]) oever.push(velden.bemonster(data.dtm, x, -y));
    oever.sort((a, b) => a - b);
    const soort = t.functie === 'zee' ? 'zee' : t.functie === 'watervlakte' ? 'meer' : 'kalm';
    water.push({ ringen, soort, volg, peil: soort === 'zee' ? 0 : oever[Math.floor(oever.length * 0.25)] - 0.25 });
  }
  const meren = water.filter(w => w.soort === 'meer');
  const meerPeil = meren.reduce((s, w) => s + w.peil, 0) / (meren.length || 1);

  // waterbodem uitdiepen (op zee diep genoeg voor de golfdalen)
  const cel = maat / n;
  const opZee = i => rasters.golvenOp((i % n + 0.5) * cel - h, (Math.floor(i / n) + 0.5) * cel - h) === 2;
  const zeeAfstand = rasters.heeftZee ? afstandTotRand(opZee, n) : null;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * cel - h, z = (j + 0.5) * cel - h;
      if (rasters.klasseOp(x, z) !== ID.water) continue;
      const golf = rasters.golvenOp(x, z);
      if (golf === 2 && volg) {
        // Grof hoogtemodel: op zee telt alleen de kustlijn van de kaart.
        dtm[j * n + i] = -0.25 - Math.min(1.55, zeeAfstand[j * n + i] * cel * 0.25);
      } else if (golf === 2) {
        // Het zeevlak loopt tot op het droge strand: flauw aflopen tot onder de golfdalen.
        const bodem = Math.max(-1.8, 1.5 - zeeAfstand[j * n + i] * cel * 0.1);
        dtm[j * n + i] = Math.min(dtm[j * n + i], bodem);
      }
      else if (golf === 1) dtm[j * n + i] = Math.min(dtm[j * n + i], meerPeil - 1);
    }
  }
  if (volg) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) * cel - h, z = (j + 0.5) * cel - h;
        if (rasters.klasseOp(x, z) === ID.water && !rasters.golvenOp(x, z)) dtm[j * n + i] -= 0.7;
      }
    }
  }
  for (const w of water) {
    if (w.soort !== 'kalm' || w.volg) continue;
    const xs = w.ringen[0].map(p => p[0]), ys = w.ringen[0].map(p => p[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) + h) / cel)), i1 = Math.min(n - 1, Math.ceil((Math.max(...xs) + h) / cel));
    const j0 = Math.max(0, Math.floor((h - Math.max(...ys)) / cel)), j1 = Math.min(n - 1, Math.ceil((h - Math.min(...ys)) / cel));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) * cel - h, z = (j + 0.5) * cel - h;
        if (rasters.klasseOp(x, z) === ID.water && !rasters.golvenOp(x, z)) dtm[j * n + i] = Math.min(dtm[j * n + i], w.peil - 0.7);
      }
    }
  }

  // wegen en paden: vlak (gemiddelde van de omgeving) en iets verdiept
  const straal = Math.max(1, Math.round(1.2 / cel));
  const wegen = new Set([ID.asfalt, ID.klinkers, ID.grind, ID.zandpad]);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (!wegen.has(rasters.klasseOp((i + 0.5) * cel - h, (j + 0.5) * cel - h))) continue;
      let som = 0, aantal = 0;
      for (let dj = -straal; dj <= straal; dj++) {
        for (let di = -straal; di <= straal; di++) {
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= n || b >= n) continue;
          som += data.dtm[b * n + a];
          aantal++;
        }
      }
      dtm[j * n + i] = som / aantal - 0.07;
    }
  }
  return { dtm, water };
}

function korrelTextuur() {
  const s = 256, d = new Uint8Array(s * s * 4), r = toeval(99);
  for (let i = 0; i < s * s; i++) {
    d[i * 4] = r() * 255;       // fijn
    d[i * 4 + 1] = r() * 255;   // tweede ruis
    d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, s, s);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function verfGrond(materiaal, rasters, maat, lijn) {
  const { m, klasse } = rasters;
  const d = new Uint8Array(m * m * 4);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      const k = klasse[j * m + i];
      const o = ((m - 1 - j) * m + i) * 4; // v = 0 is zuid
      if (k === ID.asfalt) d[o] = 255;
      else if (k === ID.zandpad || k === ID.zand) d[o + 1] = 255;
      else if (k === ID.grind || k === ID.spoor) d[o + 1] = 128;
      else if (k === ID.klinkers) d[o + 2] = 255;
      else if (k === ID.water && rasters.golven[j * m + i] !== 2) d[o + 3] = 255; // het strand houdt zijn eigen kleur
    }
  }
  // begroeiing: R = gras, G = heide, B = bos (de luchtfoto is in de winter gemaakt)
  const g = new Uint8Array(m * m * 4);
  const bos = new Set([ID.loofbos, ID.naaldbos, ID.gemengdbos, ID.struiken]);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      const k = klasse[j * m + i];
      const o = ((m - 1 - j) * m + i) * 4;
      if (k === ID.gras) g[o] = 255;
      else if (k === ID.heide) g[o + 1] = 255;
      else if (bos.has(k)) g[o + 2] = 255;
      if (rasters.gebouw[j * m + i] === 2) g[o + 3] = 255; // onder een brug
    }
  }
  const groen = new THREE.DataTexture(g, m, m);
  groen.magFilter = groen.minFilter = THREE.LinearFilter;
  groen.needsUpdate = true;
  const weging = new THREE.DataTexture(d, m, m);
  weging.magFilter = weging.minFilter = THREE.LinearFilter;
  weging.needsUpdate = true;
  const korrel = korrelTextuur();
  materiaal.userData.texturen = [weging, korrel, groen];

  materiaal.onBeforeCompile = sh => {
    sh.uniforms.weging = { value: weging };
    sh.uniforms.groen = { value: groen };
    sh.uniforms.korrel = { value: korrel };
    sh.uniforms.maat = { value: maat };
    sh.uniforms.lijnAan = lijn.lijnAan;
    sh.uniforms.schade = { value: lijn.schade };
    sh.uniforms.lijnHoogte = { value: new THREE.Vector3(lijn.basis, lijn.factor, lijn.afstand) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lijnH;\nvarying float vHoogte;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoogte = lijnH;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D weging;\nuniform sampler2D groen;\nuniform sampler2D korrel;\nuniform float maat;\nuniform float lijnAan;\nuniform vec3 lijnHoogte;\nuniform sampler2D schade;\nvarying float vHoogte;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec4 w = texture2D(weging, vMapUv);
          vec2 p = vMapUv * maat; // meters
          float fijn = texture2D(korrel, p / 6.0).r - 0.5;
          float grof = texture2D(korrel, p / 90.0).g - 0.5;
          float helder = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
          // onder een brug staat het dek op de luchtfoto: daar kale schaduwgrond
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.078, 0.065) * (1.0 + fijn * 0.6), texture2D(groen, vMapUv).a * 0.9);
          // asfalt
          vec3 asfalt = vec3(0.055, 0.058, 0.063) * (1.0 + fijn * 0.9 + grof * 0.4) + helder * 0.12;
          diffuseColor.rgb = mix(diffuseColor.rgb, asfalt, w.r * 0.8);
          // zand en grind
          float zand = smoothstep(0.6, 1.0, w.g);
          vec3 pad = mix(vec3(0.19, 0.17, 0.14), vec3(0.33, 0.23, 0.11), zand) * (1.0 + fijn * 0.8 + grof * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, pad, smoothstep(0.1, 0.45, w.g) * 0.7);
          // klinkers met voegen
          vec2 s = p / vec2(0.21, 0.11);
          s.x += mod(floor(s.y), 2.0) * 0.5;
          vec2 f = fract(s);
          float scherp = 1.0 - smoothstep(0.02, 0.1, fwidth(p.x));
          float voeg = scherp * (1.0 - step(0.08, f.x) * step(0.14, f.y));
          vec3 klinker = vec3(0.17, 0.085, 0.065) * (1.0 + fijn * 0.6 + grof * 0.3) * (1.0 - voeg * 0.45) + helder * 0.1;
          diffuseColor.rgb = mix(diffuseColor.rgb, klinker, w.b * 0.7);
          vec3 b = texture2D(groen, vMapUv).rgb;
          float tint = 0.6 + helder * 2.2 + fijn * 0.5 + grof * 0.45;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.072, 0.125, 0.028) * tint, b.r * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.06, 0.07) * tint, b.g * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.058, 0.022) * tint, b.b * 0.55);
          // waterbodem donker, overal wat korrel dichtbij
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.022, 0.012), w.a);
          diffuseColor.rgb *= 1.0 + (texture2D(korrel, p / 17.0).r - 0.5) * 0.22;
          // schroeiplekken van inslagen
          vec4 roet = texture2D(schade, vMapUv);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0025, 0.0018, 0.0013), smoothstep(0.0, 0.6, roet.a) * 0.96);
          if (lijnAan > 0.5) {
            // werkelijke hoogte t.o.v. NAP; elke vijfde lijn dikker
            float l = (vHoogte + lijnHoogte.x) / lijnHoogte.y / lijnHoogte.z;
            float breed = max(fwidth(l), 1e-5);
            float dik = abs(fract(l / 5.0 + 0.5) - 0.5) * 5.0 < 0.5 ? 3.6 : 2.0;
            float streep = 1.0 - smoothstep(dik * 0.5, dik * 0.5 + 1.0, abs(fract(l + 0.5) - 0.5) / breed);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.36, 0.04), streep * 0.95 * (1.0 - w.a));
          }
        }`);
  };
}
