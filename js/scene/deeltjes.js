// Vuur en rook als naar de camera gedraaide vlakjes. Eén soort deeltje: heet begint het als
// vuur en koelend wordt het rook, zoals een echte vuurbal.
import * as THREE from 'three';
import { toeval } from './texturen.js';

// Atlas van 2 × 2 rookplukken. R = licht van boven, G = werveling (voor het vuur), A = dichtheid.
function wolkAtlas() {
  const s = 128, d = new Uint8Array(s * 2 * s * 2 * 4), r = toeval(41);
  for (let v = 0; v < 4; v++) {
    const rooster = Array.from({ length: 64 * 64 }, () => r());
    const ruis = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), tx = x - i, ty = y - j;
      const u = tx * tx * (3 - 2 * tx), w = ty * ty * (3 - 2 * ty);
      const p = (a, b) => rooster[((b & 63) * 64) + (a & 63)];
      return (p(i, j) * (1 - u) + p(i + 1, j) * u) * (1 - w) + (p(i, j + 1) * (1 - u) + p(i + 1, j + 1) * u) * w;
    };
    const fbm = (x, y) => ruis(x, y) * 0.5 + ruis(x * 2.1 + 17, y * 2.1) * 0.27 + ruis(x * 4.3, y * 4.3 + 9) * 0.15 + ruis(x * 8.7, y * 8.7) * 0.08;
    const dicht = new Float32Array(s * s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const nx = x / s * 2 - 1, ny = y / s * 2 - 1;
        // rand laten rafelen: de straal zelf wordt vervormd
        const afstand = Math.hypot(nx, ny) + (fbm(x / 22 + 5, y / 22) - 0.5) * 0.95;
        const rand = Math.max(0, Math.min(1, (0.93 - afstand) / 0.45));
        const binnen = Math.max(0, Math.min(1, (1 - Math.hypot(nx, ny)) * 5));
        dicht[y * s + x] = rand * binnen * (0.45 + 0.9 * fbm(x / 13, y / 13));
      }
    }
    const lees = (x, y) => (x < 0 || y < 0 || x >= s || y >= s ? 0 : dicht[y * s + x]);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        // dikte erboven bepaalt de schaduw (y = 0 is bovenaan het plaatje)
        let boven = 0;
        for (let k = 1; k <= 6; k++) boven += lees(x, y - k * 5);
        const licht = Math.max(0, Math.min(1, 1.05 - boven * 0.17 + (fbm(x / 9 + 3, y / 9) - 0.5) * 0.7));
        const o = ((Math.floor(v / 2) * s + y) * s * 2 + (v % 2) * s + x) * 4;
        d[o] = licht * 255;
        d[o + 1] = Math.max(0, Math.min(1, (fbm(x / 15 + 31, y / 15 + 8) - 0.5) * 2.2 + 0.5)) * 255;
        d[o + 3] = Math.min(1, lees(x, y)) * 255;
      }
    }
  }
  const t = new THREE.DataTexture(d, s * 2, s * 2);
  t.flipY = false;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class Deeltjes {
  constructor(max, wind) {
    this.max = max;
    this.wind = wind;
    this.lijst = [];
    const geo = new THREE.InstancedBufferGeometry();
    const vlak = new THREE.PlaneGeometry(2, 2);
    geo.index = vlak.index;
    geo.setAttribute('position', vlak.getAttribute('position'));
    geo.setAttribute('uv', vlak.getAttribute('uv'));
    const maak = naam => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(naam, a);
      return a;
    };
    this.plek = maak('plek');   // xyz + grootte
    this.kleur = maak('kleur'); // rookkleur + dekking
    this.extra = maak('extra'); // draai, maaiveld, hitte, leeftijd (0..1) + variant
    geo.instanceCount = 0;
    this.uniforms = { kaart: { value: wolkAtlas() }, licht: { value: new THREE.Color(1, 1, 1) } };
    const materiaal = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      // voorvermenigvuldigd: rook dekt af, vuur telt licht op
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec4 plek, kleur, extra;
        varying vec2 vUv;
        varying vec4 vKleur;
        varying float vHitte, vLeeftijd, vHoogte;
        void main() {
          float variant = floor(extra.w);
          vUv = (vec2(uv.x, 1.0 - uv.y) + vec2(mod(variant, 2.0), floor(variant / 2.0))) * 0.5;
          vKleur = kleur;
          vHitte = extra.z;
          vLeeftijd = fract(extra.w);
          float c = cos(extra.x), s = sin(extra.x);
          vec2 p = mat2(c, s, -s, c) * position.xy * plek.w;
          vec3 rechts = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 op = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 w = plek.xyz + rechts * p.x + op * p.y;
          vHoogte = w.y - extra.y;
          // vlak voor de camera uitdoven (scheelt ook veel tekenwerk)
          vKleur.a *= smoothstep(plek.w * 0.4, plek.w * 1.6, distance(cameraPosition, plek.xyz));
          gl_Position = vKleur.a < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D kaart;
        uniform vec3 licht;
        varying vec2 vUv;
        varying vec4 vKleur;
        varying float vHitte, vLeeftijd, vHoogte;
        void main() {
          vec4 t = texture2D(kaart, vUv);
          // naarmate de pluk ouder wordt vreet hij van de randen af weg
          float ero = vLeeftijd * vLeeftijd * 0.55;
          float dicht = smoothstep(ero, ero + 0.5, t.a);
          float a = dicht * vKleur.a * smoothstep(-0.4, 1.5, vHoogte);
          if (a < 0.004) discard;
          vec3 rook = vKleur.rgb * (0.35 + 1.05 * t.r) * licht;
          float temp = vHitte * (0.25 + 1.5 * t.g);
          vec3 vuur = vec3(0.55, 0.025, 0.0) * smoothstep(0.12, 0.35, temp);
          vuur = mix(vuur, vec3(2.6, 0.55, 0.03), smoothstep(0.35, 0.6, temp));
          vuur = mix(vuur, vec3(4.6, 1.9, 0.22), smoothstep(0.6, 0.9, temp));
          vuur = mix(vuur, vec3(7.0, 5.0, 2.2), smoothstep(0.95, 1.5, temp));
          rook *= 1.0 - 0.85 * smoothstep(0.12, 0.5, temp);
          float dekt = min(1.0, a);
          gl_FragColor = vec4((rook + vuur) * dekt, dekt);
        }`
    });
    this.mesh = new THREE.Mesh(geo, materiaal);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  voeg(d) {
    if (this.lijst.length >= this.max) this.lijst.shift();
    const tint = 0.7 + Math.random() * 0.65;
    d.kleur = d.kleur.clone().multiplyScalar(tint);
    d.kleur2 = d.kleur2?.clone().multiplyScalar(tint);
    this.lijst.push({
      t: 0, draai: (Math.random() - 0.5) * 0.9, spin: (Math.random() - 0.5) * 0.25, variant: Math.floor(Math.random() * 4),
      zwaarte: 0, rem: 0, wind: 0, in: 0.05, hitte: 0, koel: 2, ...d
    });
  }

  werkBij(dt, camera) {
    let n = 0;
    for (const d of this.lijst) {
      d.t += dt;
      if (d.t >= d.duur) continue;
      if (d.t > 0) {
        d.v.multiplyScalar(Math.exp(-d.rem * dt));
        d.v.y -= d.zwaarte * dt;
        d.p.addScaledVector(d.v, dt).addScaledVector(this.wind, d.wind * dt);
        d.draai += d.spin * dt;
      }
      this.lijst[n++] = d;
    }
    this.lijst.length = n;
    // van achter naar voren tekenen
    for (const d of this.lijst) d.ver = d.p.distanceToSquared(camera.position);
    this.lijst.sort((a, b) => b.ver - a.ver);
    let i = 0;
    for (const d of this.lijst) {
      if (d.t <= 0) continue;
      const f = d.t / d.duur;
      const grootte = d.van + (d.tot - d.van) * (1 - (1 - f) ** 3);
      const dekking = d.dekking * Math.min(1, d.t / d.in) * Math.min(1, (1 - f) * 1.8);
      this.plek.setXYZW(i, d.p.x, d.p.y, d.p.z, grootte);
      const k = d.kleur, k2 = d.kleur2 ?? k;
      this.kleur.setXYZW(i, k.r + (k2.r - k.r) * f, k.g + (k2.g - k.g) * f, k.b + (k2.b - k.b) * f, dekking);
      this.extra.setXYZW(i, d.draai, d.grond, d.hitte * Math.exp(-d.koel * d.t), d.variant + Math.min(0.999, f));
      i++;
    }
    this.mesh.geometry.instanceCount = i;
    for (const a of [this.plek, this.kleur, this.extra]) a.needsUpdate = true;
  }

  wis() {
    this.lijst.length = 0;
    this.mesh.geometry.instanceCount = 0;
  }
}
