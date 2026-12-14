// Water: rustig in sloten en kanalen, golven met schuim op zee en meren,
// kleur naar afstand tot de oever en (op "hoog") spiegeling van de omgeving.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { afstandTotRand } from './klassen.js';

// golven: richting t.o.v. de wind (rad), golflengte (m). De lengtes passen niet op
// elkaar en de richtingen waaieren uit, zodat het patroon zich niet zichtbaar herhaalt.
const GOLVEN = [[0.07, 41.3], [-0.52, 29.7], [0.71, 22.9], [-0.18, 17.3], [1.03, 12.7], [-0.93, 9.9],
  [0.39, 7.3], [-0.31, 5.7], [1.31, 4.3], [-1.17, 3.4]];
const g = x => x.toFixed(4);

// Afstand (m) van elke watercel tot de oever, als textuur (4 stappen per meter, max 63 m).
function oeverAfstand(m, maat, isNat) {
  const cel = maat / m;
  const d = afstandTotRand(isNat, m);
  const uit = new Uint8Array(m * m * 4);
  for (let i = 0; i < m * m; i++) uit[i * 4] = Math.min(255, d[i] * cel * 4);
  const t = new THREE.DataTexture(uit, m, m);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function waterMateriaal(uniforms) {
  const materiaal = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.05, metalness: 0, ior: 1.33,
    transparent: true, name: 'Water'
  });
  materiaal.userData.texturen = [uniforms.afstand.value];
  materiaal.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    const golfCode = GOLVEN.map(([hoek, lengte], i) =>
      `golf(vec2(cos(windHoek + ${g(hoek)}), sin(windHoek + ${g(hoek)})), ${g(lengte)}, ${g(i * 2.399)}, p, sterkte, verschuif, helling, plooi);`).join('\n');
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float golfSchaal;
        uniform float tijd, wind, windHoek, maat;
        uniform sampler2D afstand;
        varying vec3 vWereld;
        varying float vKam, vSchaal;
        vec3 golfPlek;
        float vHak(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float vRuis(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(vHak(i), vHak(i + vec2(1, 0)), f.x), mix(vHak(i + vec2(0, 1)), vHak(i + vec2(1, 1)), f.x), f.y);
        }
        void golf(vec2 r, float lengte, float fase, vec2 p, float sterkte, inout vec3 verschuif, inout vec2 helling, inout float plooi) {
          float k = 6.2832 / lengte;
          // golfgroepen: hoogte en fase variëren langzaam over het water
          vec2 plek = p / (lengte * 3.1) + fase * 7.0 - r * tijd * 0.07;
          float a = lengte * 0.0075 * sterkte * (0.35 + 1.3 * vRuis(plek));
          float f = k * dot(r, p) - sqrt(9.81 * k) * tijd + fase + 4.0 * vRuis(plek * 0.73 + 19.1);
          float q = 0.45;
          verschuif += vec3(r.x * q * a * cos(f), a * sin(f), r.y * q * a * cos(f));
          helling += r * k * a * cos(f);
          plooi += q * k * a * sin(f);
        }`)
      .replace('#include <beginnormal_vertex>', `
        vec2 p = position.xz;
        float oever = texture2D(afstand, p / maat + 0.5).r * 63.75;
        float sterkte = golfSchaal * wind * smoothstep(0.5, 22.0, oever);
        vec3 verschuif = vec3(0.0);
        vec2 helling = vec2(0.0);
        float plooi = 0.0;
        ${golfCode}
        golfPlek = position + verschuif;
        vKam = verschuif.y / max(0.05, 0.75 * golfSchaal * wind);
        vSchaal = golfSchaal;
        vec3 objectNormal = normalize(vec3(-helling.x, 1.0 - plooi, -helling.y));`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = golfPlek;
        vWereld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float tijd, wind, windHoek, maat, spiegelAan;
        uniform sampler2D afstand, spiegel;
        uniform mat4 spiegelMatrix;
        varying vec3 vWereld;
        varying float vKam, vSchaal;
        float schuim = 0.0;
        float hak(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float ruis(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hak(i), hak(i + vec2(1, 0)), f.x), mix(hak(i + vec2(0, 1)), hak(i + vec2(1, 1)), f.x), f.y);
        }
        // helling van de ruis (analytisch), voor de rimpels
        vec2 ruisHelling(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
          float a = hak(i), b = hak(i + vec2(1, 0)), c = hak(i + vec2(0, 1)), d = hak(i + vec2(1, 1));
          return du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx);
        }
        vec2 rimpels(vec2 p) {
          vec2 wr = vec2(cos(windHoek), sin(windHoek));
          vec2 som = vec2(0.0);
          float lengte = 5.3;
          float detail = fwidth(p.x) + fwidth(p.y);
          mat2 draai = mat2(1.0, 0.0, 0.0, 1.0);
          for (int i = 0; i < 5; i++) {
            vec2 q = draai * (p - wr * tijd * (0.35 + 0.28 * sqrt(lengte))) / lengte + float(i) * 17.31;
            // te fijn voor een pixel: uitdoven tegen flikkeren
            float zicht = 1.0 - smoothstep(0.25, 0.8, detail / lengte);
            som += (ruisHelling(q) * draai) * zicht * (i < 2 ? 0.8 : 1.0);
            lengte *= 0.53;
            draai = mat2(0.737, -0.676, 0.676, 0.737) * draai;
          }
          return som;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 p = vWereld.xz;
          float oever = texture2D(afstand, p / maat + 0.5).r * 63.75;
          float diep = smoothstep(0.0, 16.0, oever);
          // zee blauwgroen met zandige ondiepte, binnenwater donker en bruinig
          vec3 ondiep = vSchaal > 0.6 ? vec3(0.09, 0.13, 0.09) : vec3(0.030, 0.038, 0.020);
          vec3 donker = vSchaal > 0.6 ? vec3(0.006, 0.030, 0.045) : vec3(0.005, 0.014, 0.014);
          diffuseColor.rgb = mix(ondiep, donker, diep);
          diffuseColor.a = mix(0.7, 0.97, diep);
          float korrel = ruis(p * 1.3 + tijd * 0.4) * 0.6 + ruis(p * 4.1 - tijd * 0.7) * 0.4;
          // branding: banden schuim die naar de kust rollen
          float zee = step(0.6, vSchaal) * smoothstep(0.05, 0.4, wind);
          float rol = pow(0.5 + 0.5 * sin(oever * 0.85 + tijd * 1.7 + ruis(p * 0.12) * 5.0), 5.0);
          float branding = zee * (1.0 - smoothstep(2.0, 16.0, oever)) * max(rol, 1.0 - smoothstep(0.4, 3.0, oever));
          // schuimkoppen bij harde wind
          // kleine, losse kopjes alleen op de hoogste toppen
          float koppen = step(0.2, vSchaal) * smoothstep(0.6, 1.0, wind)
            * smoothstep(0.75, 1.15, vKam + ruis(p * 0.9 + tijd * 0.4) * 0.35)
            * smoothstep(0.55, 0.8, ruis(p * 0.23 - tijd * 0.15)) * 0.6;
          schuim = clamp(max(branding * smoothstep(0.25, 0.7, korrel) * 1.5, koppen * smoothstep(0.2, 0.8, korrel)), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.76, 0.78), schuim);
          diffuseColor.a = max(diffuseColor.a, schuim);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // windvlagen: sommige stukken water zijn gladder dan andere
          float vlaag = 0.45 + 1.1 * ruis(vWereld.xz / 47.0 - vec2(tijd * 0.05, tijd * 0.02));
          vec2 h = rimpels(vWereld.xz) * (0.025 + 0.11 * wind) * vlaag;
          normal = normalize(normal - mat3(viewMatrix) * vec3(h.x, 0.0, h.y));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, schuim);')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        if (spiegelAan > 0.5) {
          vec3 nWereld = inverseTransformDirection(normal, viewMatrix);
          vec4 sp = spiegelMatrix * vec4(vWereld, 1.0);
          sp.xy += nWereld.xz * 0.035 * sp.w;
          vec3 beeld = texture2DProj(spiegel, sp).rgb;
          float fresnel = 0.03 + 0.97 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, beeld, clamp(fresnel, 0.0, 0.85) * (1.0 - schuim));
        }`);
  };
  return materiaal;
}

// Rooster over alle cellen met zee of meer, zodat de golven echt kunnen bewegen.
function golfRooster(rasters, maat, stap) {
  const aantal = Math.ceil(maat / stap);
  const d = maat / aantal, h = maat / 2;
  const index = new Map(), pos = [], uv = [], schaal = [], vlakken = [];
  const soortOp = (i, j) => {
    let s = 0;
    for (let a = 0; a <= 2; a++) {
      for (let b = 0; b <= 2; b++) {
        const x = -h + (i + a * 0.5) * d, z = -h + (j + b * 0.5) * d;
        s = Math.max(s, rasters.golvenOp(Math.min(x, h - 0.01), Math.min(z, h - 0.01)));
      }
    }
    return s;
  };
  const punt = (i, j, s) => {
    const k = j * (aantal + 1) + i;
    let n = index.get(k);
    if (n === undefined) {
      n = schaal.length;
      index.set(k, n);
      const x = -h + i * d, z = -h + j * d;
      pos.push(x, 0, z);
      uv.push(x, -z);
      schaal.push(s);
    }
    return n;
  };
  for (let j = 0; j < aantal; j++) {
    for (let i = 0; i < aantal; i++) {
      const soort = soortOp(i, j);
      if (!soort) continue;
      const s = soort === 2 ? 1 : 0.3;
      const a = punt(i, j, s), b = punt(i + 1, j, s), c = punt(i, j + 1, s), e = punt(i + 1, j + 1, s);
      vlakken.push(a, c, b, b, c, e);
    }
  }
  if (!vlakken.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('golfSchaal', new THREE.Float32BufferAttribute(schaal, 1));
  geo.setIndex(vlakken);
  return geo;
}

// Doorsnede van het water aan de rand van het maquetteblok.
function waterRand(rasters, velden, peilNaap) {
  const h = velden.maat / 2, pos = [];
  const zijden = [t => [t, h], t => [h, t], t => [t, -h], t => [-h, t]];
  const stap = velden.maat / 256;
  for (const zijde of zijden) {
    for (let t = -h; t < h - 0.01; t += stap) {
      const [x0, z0] = zijde(t), [x1, z1] = zijde(t + stap);
      const mx = THREE.MathUtils.clamp((x0 + x1) / 2, -h + 0.3, h - 0.3), mz = THREE.MathUtils.clamp((z0 + z1) / 2, -h + 0.3, h - 0.3);
      const peil = peilNaap(mx, mz);
      if (peil === null) continue;
      const top = peil - velden.basis;
      const b0 = velden.hoogteOp(x0, z0), b1 = velden.hoogteOp(x1, z1);
      if (b0 >= top && b1 >= top) continue;
      pos.push(x0, top, z0, x0, Math.min(b0, top), z0, x1, top, z1, x1, top, z1, x0, Math.min(b0, top), z0, x1, Math.min(b1, top), z1);
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#163b45', transparent: true, opacity: 0.85, roughness: 0.3, side: THREE.DoubleSide }));
  mesh.name = 'Waterrand';
  return mesh;
}

// Spiegelbeeld van de scène in een vlak op hoogte 'peil'.
class Spiegel {
  constructor(peil, uniforms) {
    this.peil = peil;
    this.doel = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType });
    this.camera = new THREE.PerspectiveCamera();
    this.matrix = uniforms.spiegelMatrix.value;
    uniforms.spiegel.value = this.doel.texture;
    this.uniforms = uniforms;
    this.maatVector = new THREE.Vector2();
  }

  teken(renderer, scene, camera, verberg) {
    camera.updateMatrixWorld();
    const oog = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    this.uniforms.spiegelAan.value = oog.y > this.peil ? 1 : 0;
    if (oog.y <= this.peil) return;
    renderer.getDrawingBufferSize(this.maatVector);
    const w = Math.ceil(this.maatVector.x / 2), h = Math.ceil(this.maatVector.y / 2);
    if (this.doel.width !== w || this.doel.height !== h) this.doel.setSize(w, h);

    const v = this.camera;
    const richting = camera.getWorldDirection(new THREE.Vector3());
    v.position.set(oog.x, 2 * this.peil - oog.y, oog.z);
    v.up.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    v.up.y *= -1;
    richting.y *= -1;
    v.lookAt(richting.add(v.position));
    v.far = camera.far;
    v.updateMatrixWorld();
    v.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);

    // schuin knipvlak: alles onder water niet meespiegelen
    const vlak = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.peil + 0.05).applyMatrix4(v.matrixWorldInverse);
    const k = new THREE.Vector4(vlak.normal.x, vlak.normal.y, vlak.normal.z, vlak.constant);
    const p = v.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(k.x) + p[8]) / p[0], (Math.sign(k.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    k.multiplyScalar(2 / k.dot(q));
    p[2] = k.x; p[6] = k.y; p[10] = k.z + 1; p[14] = k.w;

    const zicht = verberg.map(o => o.visible);
    for (const o of verberg) o.visible = false;
    const oudDoel = renderer.getRenderTarget();
    const schaduw = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.doel);
    renderer.clear();
    renderer.render(scene, v);
    renderer.setRenderTarget(oudDoel);
    renderer.shadowMap.autoUpdate = schaduw;
    verberg.forEach((o, i) => { o.visible = zicht[i]; });
  }

  dispose() {
    this.doel.dispose();
  }
}

export function maakWater(water, rasters, velden, { wind, kwaliteit, spiegelen }) {
  const groep = new THREE.Group();
  groep.name = 'Water';
  const leeg = { groep, animeer: null, rand: null, spiegel: null, zetWind: () => {} };
  const { maat, basis } = velden;
  const rooster = golfRooster(rasters, maat, Math.max(maat / { laag: 160, middel: 240, hoog: 420 }[kwaliteit], 1.1));
  const kalm = water.filter(w => w.soort === 'kalm');
  if (!rooster && !kalm.length) return leeg;

  // zee en meren: één rooster per peil zou naden geven, daarom het gemiddelde meerpeil
  const zee = water.some(w => w.soort === 'zee') || rasters.heeftZee;
  const meren = water.filter(w => w.soort === 'meer');
  const golfPeil = zee ? 0 : meren.reduce((s, w) => s + w.peil, 0) / (meren.length || 1);
  const m = rasters.m;
  const nat = i => {
    const x = (i % m + 0.5) / m * maat - maat / 2, z = (Math.floor(i / m) + 0.5) / m * maat - maat / 2;
    if (!rasters.isWater(rasters.klasse[i])) return false;
    return !rasters.golvenOp(x, z) || velden.hoogteOp(x, z) + basis < golfPeil - 0.05;
  };
  const uniforms = {
    tijd: { value: 0 }, wind: { value: 0 }, windHoek: { value: 0.6 }, maat: { value: maat },
    afstand: { value: oeverAfstand(m, maat, nat) },
    spiegel: { value: null }, spiegelMatrix: { value: new THREE.Matrix4() }, spiegelAan: { value: 0 }
  };
  const materiaal = waterMateriaal(uniforms);

  const hellend = [];
  for (const w of kalm) {
    const [buiten, ...gaten] = w.ringen.map(r => r.map(([x, y]) => new THREE.Vector2(x, y)));
    const vorm = new THREE.Shape(buiten);
    vorm.holes = gaten.map(p => new THREE.Path(p));
    const geo = new THREE.ShapeGeometry(vorm);
    geo.rotateX(-Math.PI / 2);
    geo.setAttribute('golfSchaal', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
    if (w.volg) {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, velden.hoogteOp(p.getX(i), p.getZ(i)) + 0.55);
      hellend.push(geo);
      continue;
    }
    const mesh = new THREE.Mesh(geo, materiaal);
    mesh.position.y = w.peil - basis;
    mesh.receiveShadow = true;
    groep.add(mesh);
  }
  if (hellend.length) {
    const mesh = new THREE.Mesh(mergeGeometries(hellend), materiaal);
    mesh.receiveShadow = true;
    groep.add(mesh);
    for (const geo of hellend) geo.dispose();
  }

  if (rooster) {
    const mesh = new THREE.Mesh(rooster, materiaal);
    mesh.position.y = golfPeil - basis;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    groep.add(mesh);
  }

  const rand = waterRand(rasters, velden, (x, z) => {
    if (rasters.golvenOp(x, z)) return golfPeil;
    return rasters.isWater(rasters.klasseOp(x, z)) ? velden.hoogteOp(x, z) + basis + 0.65 : null;
  });

  // spiegeling: op het peil van het grootste wateroppervlak
  const vlak = kalm.filter(w => !w.volg);
  const grootste = rooster ? golfPeil : vlak.map(w => w.peil).sort((a, b) => a - b)[vlak.length >> 1];
  const spiegel = spiegelen && grootste !== undefined ? new Spiegel(grootste - basis, uniforms) : null;

  const zetWind = v => { uniforms.wind.value = v; };
  zetWind(wind);
  return {
    groep, rand, spiegel, zetWind,
    animeer: dt => { uniforms.tijd.value += dt; }
  };
}
