// Artillerie als visuele simulatie: aanvliegende granaten, explosies, rook, puin en kraters.
import * as THREE from 'three';
import { toeval } from './texturen.js';

export const MUNITIE = {
  mortier: { naam: 'Mortier 81 mm', straal: 2.4, vuur: 4, aarde: 45, rook: 22, puin: 45, vlucht: 2.6, apex: 260, spreiding: 18 },
  houwitser: { naam: 'Houwitser 155 mm', straal: 5, vuur: 8.5, aarde: 90, rook: 42, puin: 110, vlucht: 2.2, apex: 130, spreiding: 35 },
  lucht: { naam: '155 mm luchtexplosie', straal: 4, vuur: 6, aarde: 0, rook: 30, puin: 0, vlucht: 2.2, apex: 130, spreiding: 35, lucht: 11 },
  mk82: { naam: 'Vliegtuigbom 250 kg', straal: 9, vuur: 17, aarde: 120, rook: 60, puin: 260, vlucht: 3, bom: 1 },
  mk83: { naam: 'Vliegtuigbom 450 kg', straal: 12, vuur: 23, aarde: 150, rook: 75, puin: 340, vlucht: 3.2, bom: 1.25 },
  mk84: { naam: 'Vliegtuigbom 900 kg', straal: 16, vuur: 32, aarde: 190, rook: 95, puin: 460, vlucht: 3.4, bom: 1.6 },
  rook: { naam: 'Rookgranaat', straal: 0, vuur: 0, aarde: 0, rook: 90, puin: 0, vlucht: 2.6, apex: 180, spreiding: 30, scherm: true }
};

const WIND = new THREE.Vector3(1.6, 0, 0.7);
const tussen = (a, b) => a + Math.random() * (b - a);

// zachte, rafelige rookplok
function plokTextuur() {
  const s = 128, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d'), r = toeval(12);
  for (let i = 0; i < 90; i++) {
    const h = r() * 6.283, d = Math.sqrt(r()) * s * 0.3, straal = s * (0.08 + r() * 0.13);
    const x = s / 2 + Math.cos(h) * d, y = s / 2 + Math.sin(h) * d;
    const v = g.createRadialGradient(x, y, 0, x, y, straal);
    const grijs = 150 + Math.floor(r() * 105);
    v.addColorStop(0, `rgba(${grijs},${grijs},${grijs},0.5)`);
    v.addColorStop(1, `rgba(${grijs},${grijs},${grijs},0)`);
    g.fillStyle = v;
    g.fillRect(0, 0, s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// Deeltjes als naar de camera gedraaide vlakjes.
class Deeltjes {
  constructor(max, textuur, gloeit) {
    this.max = max;
    this.gloeit = gloeit;
    this.lijst = [];
    const geo = new THREE.InstancedBufferGeometry();
    const vlak = new THREE.PlaneGeometry(2, 2);
    geo.index = vlak.index;
    geo.setAttribute('position', vlak.getAttribute('position'));
    geo.setAttribute('uv', vlak.getAttribute('uv'));
    this.plek = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);   // xyz + grootte
    this.kleur = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);  // rgb + dekking
    this.extra = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);  // draai, maaiveld
    for (const a of [this.plek, this.kleur, this.extra]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('plek', this.plek);
    geo.setAttribute('kleur', this.kleur);
    geo.setAttribute('extra', this.extra);
    geo.instanceCount = 0;
    this.uniforms = { kaart: { value: textuur }, licht: { value: new THREE.Color(1, 1, 1) } };
    const materiaal = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: gloeit ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        attribute vec4 plek, kleur;
        attribute vec2 extra;
        varying vec2 vUv;
        varying vec4 vKleur;
        varying float vBoven, vHoogte;
        void main() {
          vUv = uv;
          vKleur = kleur;
          float c = cos(extra.x), s = sin(extra.x);
          vec2 p = mat2(c, s, -s, c) * position.xy * plek.w;
          vec3 rechts = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 op = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 w = plek.xyz + rechts * p.x + op * p.y;
          vHoogte = w.y - extra.y;
          vBoven = (mat2(c, s, -s, c) * position.xy).y;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D kaart;
        uniform vec3 licht;
        varying vec2 vUv;
        varying vec4 vKleur;
        varying float vBoven, vHoogte;
        void main() {
          vec4 t = texture2D(kaart, vUv);
          float a = t.a * vKleur.a * smoothstep(-0.4, 1.2, vHoogte);
          if (a < 0.004) discard;
          vec3 k = vKleur.rgb * ${gloeit ? '(0.5 + t.r)' : '(0.55 + 0.6 * t.r) * (0.9 + 0.25 * vBoven) * licht'};
          gl_FragColor = vec4(k, min(a, 1.0));
        }`
    });
    this.mesh = new THREE.Mesh(geo, materiaal);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = gloeit ? 11 : 10;
  }

  voeg(d) {
    if (this.lijst.length >= this.max) this.lijst.shift();
    if (!this.gloeit) {
      const tint = tussen(0.6, 1.45);
      d.kleur = d.kleur.clone().multiplyScalar(tint);
      d.kleur2 = d.kleur2?.clone().multiplyScalar(tint);
    }
    this.lijst.push({ t: 0, draai: tussen(0, 6.3), spin: tussen(-0.4, 0.4), zwaarte: 0, rem: 0, wind: 0, in: 0.05, ...d });
  }

  werkBij(dt, camera) {
    let n = 0;
    for (const d of this.lijst) {
      d.t += dt;
      if (d.t >= d.duur) continue;
      if (d.t > 0) {
        const rem = Math.exp(-d.rem * dt);
        d.v.multiplyScalar(rem);
        d.v.y -= d.zwaarte * dt;
        d.p.addScaledVector(d.v, dt).addScaledVector(WIND, d.wind * dt);
        d.draai += d.spin * dt;
      }
      this.lijst[n++] = d;
    }
    this.lijst.length = n;
    // doorzichtige rook van achter naar voren tekenen
    if (!this.gloeit) this.lijst.sort((a, b) => b.p.distanceToSquared(camera.position) - a.p.distanceToSquared(camera.position));
    let i = 0;
    for (const d of this.lijst) {
      if (d.t <= 0) continue;
      const f = d.t / d.duur;
      const grootte = d.van + (d.tot - d.van) * (1 - (1 - f) ** 3);
      const dekking = d.dekking * Math.min(1, d.t / d.in) * (1 - f) ** 1.2;
      this.plek.setXYZW(i, d.p.x, d.p.y, d.p.z, grootte);
      const k = d.kleur, k2 = d.kleur2 ?? k;
      this.kleur.setXYZW(i, k.r + (k2.r - k.r) * f, k.g + (k2.g - k.g) * f, k.b + (k2.b - k.b) * f, dekking);
      this.extra.setXY(i, d.draai, d.grond);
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

// Geluid wordt ter plekke gemaakt en komt vertraagd aan, net als in het echt.
class Geluid {
  constructor() { this.aan = true; }

  klaar() {
    if (!this.aan) return null;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.ruis) {
      this.ruis = this.ctx.createBuffer(1, this.ctx.sampleRate * 3, this.ctx.sampleRate);
      const d = this.ruis.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.ctx;
  }

  knal(afstand, zwaar) {
    const c = this.klaar();
    if (!c) return;
    const t = c.currentTime + Math.min(3, afstand / 343);
    const sterkte = Math.min(1, 60 / (afstand + 30)) * (zwaar ? 1 : 0.7);
    const bron = c.createBufferSource(), filter = c.createBiquadFilter(), g = c.createGain();
    bron.buffer = this.ruis;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.max(300, 3200 - afstand * 6), t);
    filter.frequency.exponentialRampToValueAtTime(60, t + 1.8);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(sterkte, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + (zwaar ? 2.6 : 1.5));
    bron.connect(filter).connect(g).connect(c.destination);
    bron.start(t);
    bron.stop(t + 3);
    const dreun = c.createOscillator(), dg = c.createGain();
    dreun.frequency.setValueAtTime(zwaar ? 70 : 110, t);
    dreun.frequency.exponentialRampToValueAtTime(25, t + 0.7);
    dg.gain.setValueAtTime(sterkte, t);
    dg.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    dreun.connect(dg).connect(c.destination);
    dreun.start(t);
    dreun.stop(t + 1);
  }

  straaljager() {
    const c = this.klaar();
    if (!c) return;
    const t = c.currentTime;
    const bron = c.createBufferSource(), filter = c.createBiquadFilter(), g = c.createGain();
    bron.buffer = this.ruis;
    bron.loop = true;
    filter.type = 'bandpass';
    filter.Q.value = 0.6;
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(220, t + 7);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 2.4);
    g.gain.exponentialRampToValueAtTime(0.001, t + 7.5);
    bron.connect(filter).connect(g).connect(c.destination);
    bron.start(t);
    bron.stop(t + 8);
  }

  fluit(duur) {
    const c = this.klaar();
    if (!c) return;
    const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(1500, t);
    o.frequency.exponentialRampToValueAtTime(420, t + duur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + duur);
    g.gain.setValueAtTime(0, t + duur + 0.01);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + duur + 0.05);
  }
}

function maakToestel() {
  const groep = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#6d757c', roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide });
  const romp = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.95, 11, 10).rotateZ(-Math.PI / 2), mat);
  const neus = new THREE.Mesh(new THREE.ConeGeometry(0.8, 3.5, 10).rotateZ(-Math.PI / 2), mat);
  neus.position.x = 7.2;
  const vlak = punten => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(punten.flat(), 3));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  };
  groep.add(romp, neus,
    vlak([[2.5, 0, 0], [-3.5, 0, 6.5], [-3, 0, 0]]), vlak([[2.5, 0, 0], [-3, 0, 0], [-3.5, 0, -6.5]]),
    vlak([[-3.5, 0, 0], [-6.5, 0, 3], [-5.8, 0, 0]]), vlak([[-3.5, 0, 0], [-5.8, 0, 0], [-6.5, 0, -3]]),
    vlak([[-3, 0, 0], [-6.2, 3.2, 0], [-5.6, 0, 0]]));
  const straal = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2, 0.8) }));
  straal.position.x = -5.6;
  groep.add(straal);
  groep.scale.setScalar(2);
  return groep;
}

export class Artillerie {
  constructor(viewer) {
    this.viewer = viewer;
    this.groep = new THREE.Group();
    this.groep.name = 'Artillerie';
    viewer.scene.add(this.groep);
    const textuur = plokTextuur();
    this.rook = new Deeltjes(4200, textuur, false);
    this.vuur = new Deeltjes(1400, textuur, true);
    this.groep.add(this.rook.mesh, this.vuur.mesh);
    this.geluid = new Geluid();
    // vaste lampen, zodat de shaders niet opnieuw vertaald hoeven te worden
    this.lampen = [0, 1, 2].map(() => {
      const l = new THREE.PointLight('#ffb060', 0, 220, 2);
      viewer.scene.add(l);
      return { licht: l, piek: 0, t: 0 };
    });

    const MAX_PUIN = 1600;
    this.puin = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1),
      new THREE.MeshStandardMaterial({ color: '#4a3c2c', roughness: 1 }), MAX_PUIN);
    this.puin.frustumCulled = false;
    this.puin.castShadow = true;
    this.puin.count = 0;
    this.groep.add(this.puin);
    this.brokken = [];

    this.kraters = new THREE.Group();
    this.groep.add(this.kraters);
    this.kraterMateriaal = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });

    this.doek = document.createElement('canvas');
    this.doek.width = this.doek.height = 2048;
    this.schade = new THREE.CanvasTexture(this.doek);

    this.granaten = [];
    this.toestellen = [];
    this.wachtrij = [];
    this.ringen = [];
    this.schok = 0;
    this.gloed = 0;
    this.tijd = 0;
  }

  begin(velden, rasters) {
    this.wis();
    this.velden = velden;
    this.rasters = rasters;
  }

  wis() {
    this.rook.wis();
    this.vuur.wis();
    for (const g of this.granaten) this.ruim(g.mesh);
    for (const r of this.ringen) this.ruim(r.mesh);
    for (const k of [...this.kraters.children]) this.ruim(k);
    for (const v of this.toestellen) this.ruimGroep(v.toestel);
    this.toestellen = [];
    this.granaten = [];
    this.wachtrij = [];
    this.ringen = [];
    this.brokken = [];
    this.puin.count = 0;
    for (const l of this.lampen) { l.licht.intensity = 0; l.piek = 0; }
    this.doek.getContext('2d').clearRect(0, 0, 2048, 2048);
    this.schade.needsUpdate = true;
  }

  ruim(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    if (mesh.material !== this.kraterMateriaal) mesh.material.dispose();
  }

  ruimGroep(groep) {
    groep.removeFromParent();
    groep.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  }

  // hoogte van wat je raakt op (x, z): maaiveld of wateroppervlak
  oppervlak(x, z) {
    const grond = this.velden.hoogteOp(x, z);
    if (this.rasters.klasseOp(x, z) !== this.waterId) return { y: grond, water: false };
    return { y: this.rasters.golvenOp(x, z) === 2 ? -this.velden.basis : grond + 0.7, water: true };
  }

  // Een straaljager vliegt dwars door het beeld en laat de bommen op het doel vallen.
  bombardement(doel, m, aantal) {
    const e = this.viewer.camera.matrixWorld.elements;
    const koers = new THREE.Vector3(e[0], 0, e[2]).normalize();
    const snelheid = 130, hoogte = doel.y + 85, aanloop = 2.4;
    const start = doel.clone().addScaledVector(koers, -snelheid * (m.vlucht + aanloop));
    start.y = hoogte;
    const toestel = maakToestel();
    toestel.position.copy(start);
    toestel.rotation.y = Math.atan2(-koers.z, koers.x);
    this.groep.add(toestel);
    this.toestellen.push({ toestel, koers, snelheid, t: 0 });
    const afstand = m.straal * 3.2;
    for (let i = 0; i < aantal; i++) {
      const s = (i - (aantal - 1) / 2) * afstand;
      const x = doel.x + koers.x * s + (aantal > 1 ? tussen(-4, 4) : 0);
      const z = doel.z + koers.z * s + (aantal > 1 ? tussen(-4, 4) : 0);
      const y = aantal === 1 ? doel.y : this.oppervlak(x, z).y;
      this.wachtrij.push({ na: this.tijd + aanloop + s / snelheid, doel: new THREE.Vector3(x, y, z), m, koers, snelheid, hoogte });
    }
    this.geluid.straaljager();
  }

  lanceerBom({ doel, m, koers, snelheid, hoogte }) {
    const start = doel.clone().addScaledVector(koers, -snelheid * m.vlucht);
    start.y = hoogte;
    const midden = start.clone().lerp(doel, 0.5);
    midden.y = hoogte;
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.45 * m.bom, 2.4 * m.bom, 4, 8),
      new THREE.MeshStandardMaterial({ color: '#39402f', roughness: 0.6 }));
    mesh.position.copy(start);
    this.groep.add(mesh);
    this.granaten.push({ mesh, baan: new THREE.QuadraticBezierCurve3(start, midden, doel.clone()), t: 0, m, doel });
    this.geluid.fluit(m.vlucht);
  }

  vuurMissie(doel, soort, aantal) {
    const m = MUNITIE[soort];
    this.geluid.klaar();
    if (m.bom) return this.bombardement(doel, m, aantal);
    for (let i = 0; i < aantal; i++) {
      const straal = aantal === 1 ? 0 : Math.sqrt(Math.random()) * m.spreiding * (aantal > 8 ? 1.6 : 1);
      const hoek = tussen(0, 6.283);
      const x = doel.x + Math.cos(hoek) * straal, z = doel.z + Math.sin(hoek) * straal;
      // bij meerdere granaten per stuk kort na elkaar
      const na = aantal === 1 ? 0 : Math.floor(i / 6) * 3.5 + Math.random() * 1.2;
      const y = aantal === 1 ? doel.y : this.oppervlak(x, z).y;
      this.wachtrij.push({ na: this.tijd + na, doel: new THREE.Vector3(x, y, z), m });
    }
  }

  lanceer({ doel, m }) {
    const camera = this.viewer.camera.position;
    const richting = new THREE.Vector3(camera.x - doel.x, 0, camera.z - doel.z).normalize();
    const start = doel.clone().addScaledVector(richting, 320);
    start.y = doel.y + m.apex * 0.35;
    const top = doel.clone().addScaledVector(richting, 120);
    top.y = doel.y + m.apex;
    const einde = doel.clone();
    if (m.lucht) einde.y += m.lucht;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.4, 0.8) }));
    mesh.position.copy(start);
    this.groep.add(mesh);
    this.granaten.push({ mesh, baan: new THREE.QuadraticBezierCurve3(start, top, einde), t: 0, m, doel });
    this.geluid.fluit(m.vlucht);
  }

  // grote vuurkolom die omhoog rolt en uitwaaiert
  paddenstoel(plek, grond, R, water) {
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const k = (hex, f = 1) => new THREE.Color(hex).multiplyScalar(f);
    const rem = 0.62;
    // hoed: een rollende ring die hoog boven de inslag uitwaaiert
    for (let i = 0; i < R * 6; i++) {
      const h = tussen(0, 6.283), uit = Math.sqrt(Math.random());
      const p = plek.clone().add(v(Math.cos(h) * R * 0.3, R * 0.4, Math.sin(h) * R * 0.3));
      const vaart = v(Math.cos(h) * uit * R * 1.35, (tussen(2.2, 2.5) + 0.45 * Math.sqrt(1 - uit * uit) * Math.random()) * R, Math.sin(h) * uit * R * 1.35);
      this.rook.voeg({
        t: -tussen(0, 0.35), p, v: vaart, grond: grond - 2, rem, wind: 1, in: 0.2, duur: tussen(16, 34),
        van: R * 0.22, tot: R * tussen(0.55, 1), dekking: water ? 0.35 : 0.85,
        kleur: k(water ? '#dfe9ee' : '#6a4024'), kleur2: k(water ? '#e8eef0' : '#77716a')
      });
      if (!water && i % 3 === 0) {
        this.vuur.voeg({
          p: p.clone(), v: vaart.clone(), grond: grond - 2, rem, duur: tussen(0.8, 2.4), in: 0.05,
          van: R * 0.2, tot: R * tussen(0.35, 0.65), dekking: 0.8, kleur: k('#ffb040', 2.6), kleur2: k('#7a1500', 0.6)
        });
      }
    }
    // steel: smal en opgebouwd van onder naar boven
    for (let i = 0; i < R * 4; i++) {
      const h = tussen(0, 6.283), f = Math.random();
      this.rook.voeg({
        t: -tussen(0.2, 1.8), p: plek.clone().add(v(Math.cos(h) * R * 0.18, 0.5, Math.sin(h) * R * 0.18)), grond,
        v: v(Math.cos(h) * 0.5, f * R * 2.4, Math.sin(h) * 0.5), rem, wind: 0.9, in: 0.6,
        duur: tussen(14, 28), van: R * 0.18, tot: R * tussen(0.3, 0.55), dekking: water ? 0.3 : 0.8,
        kleur: k(water ? '#d5e0e6' : '#4a3a2a'), kleur2: k(water ? '#e8eef0' : '#857d72')
      });
    }
    if (!water) {
      this.ring(v(plek.x, grond + 1, plek.z), R * 16, 1.1);
      this.koepel(v(plek.x, grond, plek.z), R * 11);
    }
  }

  // zichtbare drukgolf
  koepel(plek, bereik) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#e8e4da', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.position.copy(plek);
    this.groep.add(mesh);
    this.ringen.push({ mesh, bereik, t: 0, duur: 0.7, dekking: 0.22 });
  }

  flits(plek, sterkte, bereik = 220) {
    const lamp = this.lampen.reduce((a, b) => (a.licht.intensity <= b.licht.intensity ? a : b));
    lamp.licht.position.copy(plek);
    lamp.licht.distance = bereik;
    lamp.piek = sterkte;
    lamp.t = 0;
    this.gloed = 0.6;
  }

  inslag({ doel, m, mesh }) {
    const plek = mesh.position.clone();
    this.ruim(mesh);
    const { y: vlak, water } = this.oppervlak(plek.x, plek.z);
    // een bom slaat door daken heen
    if (m.bom) plek.y = vlak;
    const grond = m.lucht ? vlak : plek.y;
    const opDak = !m.lucht && !water && plek.y > vlak + 1.5;
    const R = m.straal;
    const afstand = this.viewer.camera.position.distanceTo(plek);
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const k = (hex, f = 1) => new THREE.Color(hex).multiplyScalar(f);
    this.geluid.knal(m.bom ? afstand * 0.4 : afstand, R > 3);

    if (m.scherm) {
      for (let i = 0; i < m.rook; i++) {
        this.rook.voeg({
          t: -i * 0.09, p: plek.clone().add(v(tussen(-1, 1), 0.5, tussen(-1, 1))), grond,
          v: v(tussen(-2.5, 2.5), tussen(0.6, 2.8), tussen(-2.5, 2.5)), rem: 0.45, wind: 0.75, in: 0.5,
          duur: tussen(22, 34), van: 1, tot: tussen(8, 13), dekking: 0.75, kleur: k('#e8e8e4')
        });
      }
      return;
    }

    this.flits(plek.clone().add(v(0, 3 + (m.bom ? R : 0), 0)), R * R * 900, Math.max(220, R * 45));
    this.schok = Math.max(this.schok, Math.min(m.bom ? 2.6 : 1, R * R * 2.2 / (afstand + 20)));
    if (m.bom) this.paddenstoel(plek, grond, R, water);
    // witte kern en vuurbal
    this.vuur.voeg({ p: plek.clone().add(v(0, 1, 0)), v: v(0, 0, 0), grond: grond - 2, duur: 0.16, van: R, tot: R * 3.2, dekking: 1, kleur: k('#fff3d0', water ? 2 : 7), in: 0.01 });
    for (let i = 0; i < (water ? 6 : 22); i++) {
      this.vuur.voeg({
        p: plek.clone().add(v(tussen(-0.4, 0.4) * R, tussen(0, 0.5) * R, tussen(-0.4, 0.4) * R)), grond: grond - 1,
        v: v(tussen(-1.6, 1.6) * R, tussen(0.3, 2.4) * R, tussen(-1.6, 1.6) * R), rem: 4, duur: tussen(0.35, 1.1),
        van: m.vuur * 0.2, tot: m.vuur * tussen(0.45, 0.8), dekking: 0.9, kleur: k('#ffc060', 3.2), kleur2: k('#c22a00', 1.1), in: 0.02
      });
    }
    // vonken
    for (let i = 0; i < 40; i++) {
      this.vuur.voeg({
        p: plek.clone().add(v(0, 0.5, 0)), grond: grond - 1, v: v(tussen(-1, 1), tussen(0.1, 1.4), tussen(-1, 1)).multiplyScalar(R * 7),
        rem: 1.6, zwaarte: 14, duur: tussen(0.35, 1.1), van: 0.22, tot: 0.1, dekking: 1, kleur: k('#ffd080', 5), in: 0.01
      });
    }

    // fontein van aarde of water
    const hoog = m.lucht ? 0 : (m.aarde || 0);
    for (let i = 0; i < hoog; i++) {
      const uit = tussen(0, 1.1);
      this.rook.voeg({
        p: plek.clone().add(v(tussen(-0.3, 0.3) * R, 0.2, tussen(-0.3, 0.3) * R)), grond,
        v: v(Math.cos(i) * uit * R * 1.5, tussen(1.5, water ? 6.5 : 4.8) * R, Math.sin(i) * uit * R * 1.5),
        rem: 0.9, zwaarte: 16, duur: tussen(1.3, 3.2), van: R * 0.2, tot: R * tussen(0.5, 1.1), dekking: 0.95,
        kleur: k(water ? '#e8f2f6' : opDak ? '#8a6a58' : ['#3b2d1e', '#54412b', '#2e241a'][i % 3])
      });
    }
    // stofring over de grond
    if (!m.lucht && !water) {
      for (let i = 0; i < 26; i++) {
        const h = i / 26 * 6.283;
        this.rook.voeg({
          p: v(plek.x, grond + 0.6, plek.z), grond, v: v(Math.cos(h), tussen(0.02, 0.15), Math.sin(h)).multiplyScalar(R * tussen(3, 4.5)),
          rem: 2.4, wind: 0.4, duur: tussen(2.5, 5), van: R * 0.3, tot: R * tussen(0.9, 1.4), dekking: 0.5, kleur: k('#8d7d66')
        });
      }
      this.ring(v(plek.x, grond + 0.4, plek.z), R * 9);
    }
    // rookzuil die blijft hangen
    for (let i = 0; i < (water ? 10 : m.bom ? m.rook / 2 : m.rook); i++) {
      this.rook.voeg({
        t: -tussen(0.05, 1.1), p: plek.clone().add(v(tussen(-0.6, 0.6) * R, tussen(0, 1) * R, tussen(-0.6, 0.6) * R)), grond: grond - (m.lucht ? 3 : 0),
        v: v(tussen(-0.5, 0.5) * R, tussen(0.15, m.bom ? 0.5 : 1.3) * R, tussen(-0.5, 0.5) * R), rem: 0.9, wind: 0.8, in: 0.4,
        duur: tussen(10, 24), van: R * 0.5, tot: R * tussen(1.4, 2.5), dekking: water ? 0.3 : 0.7,
        kleur: k(water ? '#d8e2e6' : m.lucht ? '#2c2b2a' : '#3f3a34'), kleur2: k(water ? '#e8eef0' : '#8c8881')
      });
    }

    if (m.lucht) {
      this.velbomen(plek.x, plek.z, R * 0.8, R * 2.4);
      return;
    }
    if (water) {
      this.ring(v(plek.x, grond + 0.25, plek.z), R * 7);
      return;
    }
    this.strooiPuin(plek, grond, m, opDak);
    this.beschadig(plek, m.bom ? R * 2.8 : R * 1.7, m.bom ? R * 1.1 : 0);
    if (!opDak) {
      this.maakKrater(plek.x, plek.z, R);
      this.schroei(plek.x, plek.z, R * 2.6);
    }
    this.velbomen(plek.x, plek.z, R * 1.2, R * (m.bom ? 4.5 : 3));
  }

  ring(plek, bereik, duur = 0.55) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#d9d2c4', transparent: true, depthWrite: false }));
    mesh.position.copy(plek);
    this.groep.add(mesh);
    this.ringen.push({ mesh, bereik, t: 0, duur, dekking: 0.45 });
  }

  strooiPuin(plek, grond, m, opDak) {
    for (let i = 0; i < m.puin; i++) {
      if (this.brokken.length >= this.puin.instanceMatrix.count) this.brokken.shift();
      this.brokken.push({
        p: plek.clone().add(new THREE.Vector3(0, 0.4, 0)),
        v: new THREE.Vector3(tussen(-1, 1) * m.straal * 3.4, tussen(1, 4) * m.straal, tussen(-1, 1) * m.straal * 3.4),
        r: new THREE.Euler(tussen(0, 6), tussen(0, 6), tussen(0, 6)),
        s: tussen(0.07, opDak ? 0.45 : 0.3) * (m.straal > 3 ? 1.3 : 1),
        rust: false
      });
    }
  }

  // Krater: opgeworpen rand rond een donkere kom, over het maaiveld gelegd.
  maakKrater(cx, cz, R) {
    const stralen = R > 6 ? 18 : 12, hoeken = R > 6 ? 64 : 40, pos = [], kleur = [], index = [];
    const wal = Math.min(0.2 * R, 0.7 + 0.07 * R);
    const rand = Array.from({ length: hoeken }, () => tussen(0.8, 1.2));
    const tint = new THREE.Color();
    for (let i = 0; i <= stralen; i++) {
      const f = i / stralen * 1.9; // 1 = kraterrand
      for (let j = 0; j < hoeken; j++) {
        const h = j / hoeken * 6.283, s = f * R * rand[j];
        const x = cx + Math.cos(h) * s, z = cz + Math.sin(h) * s;
        const profiel = f < 1 ? 0.06 + wal * f ** 3 : 0.06 + wal * Math.max(0, 1 - (f - 1) / 0.75) ** 2;
        pos.push(x, this.velden.hoogteOp(x, z) + profiel * tussen(0.85, 1.15), z);
        tint.set(f < 0.55 ? '#0d0a08' : f < 1.15 ? '#3a2b1c' : '#5a4630').multiplyScalar(tussen(0.75, 1.2));
        kleur.push(tint.r, tint.g, tint.b, f < 1.2 ? 1 : Math.max(0, 1 - (f - 1.2) / 0.7));
      }
    }
    for (let i = 0; i < stralen; i++) {
      for (let j = 0; j < hoeken; j++) {
        const a = i * hoeken + j, b = i * hoeken + (j + 1) % hoeken, c = a + hoeken, d = b + hoeken;
        index.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(kleur, 4));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.kraterMateriaal);
    mesh.receiveShadow = true;
    this.kraters.add(mesh);
    if (this.kraters.children.length > 120) this.ruim(this.kraters.children[0]);
  }

  // zwartgeblakerde grond in de terreintextuur
  schroei(x, z, straal) {
    const g = this.doek.getContext('2d'), s = 2048 / this.velden.maat;
    const px = (x + this.velden.maat / 2) * s, py = (z + this.velden.maat / 2) * s;
    for (let i = 0; i < 26; i++) {
      const h = tussen(0, 6.283), d = i ? tussen(0.2, 1) * straal * s : 0, r = (i ? tussen(0.12, 0.4) : 0.75) * straal * s;
      const v = g.createRadialGradient(px + Math.cos(h) * d, py + Math.sin(h) * d, 0, px + Math.cos(h) * d, py + Math.sin(h) * d, r);
      v.addColorStop(0, 'rgba(12,9,6,0.55)');
      v.addColorStop(1, 'rgba(12,9,6,0)');
      g.fillStyle = v;
      g.fillRect(px - straal * s * 2, py - straal * s * 2, straal * s * 4, straal * s * 4);
    }
    this.schade.needsUpdate = true;
  }

  // Muren en daken vlak bij de inslag storten deels in.
  beschadig(plek, straal, plat = 0) {
    const gebouwen = this.viewer.wereld.getObjectByName('Gebouwen');
    gebouwen?.traverse(o => {
      if (!o.isMesh) return;
      const geo = o.geometry;
      geo.boundingSphere ?? geo.computeBoundingSphere();
      if (geo.boundingSphere.center.distanceTo(plek) > geo.boundingSphere.radius + straal) return;
      const p = geo.attributes.position, c = geo.attributes.color;
      let geraakt = false;
      for (let i = 0; i < p.count; i++) {
        const d = Math.hypot(p.getX(i) - plek.x, p.getZ(i) - plek.z);
        if (d > straal) continue;
        const grond = this.velden.hoogteOp(p.getX(i), p.getZ(i));
        const boven = p.getY(i) - grond;
        if (boven < 0.6) continue;
        // zelfde plek geeft dezelfde verlaging, zodat muur en dak aan elkaar blijven
        const ruis = Math.abs(Math.sin(p.getX(i) * 12.9 + p.getZ(i) * 78.2 + p.getY(i) * 37.7) * 43758.5) % 1;
        // vlak bij een bom blijft alleen puin over
        p.setY(i, grond + boven * (d < plat ? 0.03 + 0.16 * ruis : 0.25 + 0.55 * ruis * (0.4 + 0.6 * d / straal)));
        if (c) c.setXYZ(i, c.getX(i) * 0.35, c.getY(i) * 0.32, c.getZ(i) * 0.3);
        geraakt = true;
      }
      if (!geraakt) return;
      p.needsUpdate = true;
      if (c) c.needsUpdate = true;
      geo.computeVertexNormals();
    });
  }

  // Bomen dichtbij verdwijnen, iets verder knakken ze van de inslag af.
  velbomen(x, z, weg, om) {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const as = new THREE.Vector3(), kantel = new THREE.Quaternion();
    this.viewer.bomen?.traverse(o => {
      if (!o.isInstancedMesh) return;
      let geraakt = false;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        const dx = m.elements[12] - x, dz = m.elements[14] - z, d = Math.hypot(dx, dz);
        if (d > om) continue;
        m.decompose(p, q, s);
        // de hoek hangt alleen van de boom af, zodat dichtbij- en veraf-model gelijk vallen
        const ruis = Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5) % 1;
        if (d < weg) s.set(0, 0, 0);
        else {
          if (Math.abs(q.x) + Math.abs(q.z) > 0.2) continue; // ligt al om
          as.set(dz, 0, -dx).normalize();
          q.premultiply(kantel.setFromAxisAngle(as, (1 - (d - weg) / (om - weg)) * 1.2 + ruis * 0.3));
        }
        o.setMatrixAt(i, m.compose(p, q, s));
        geraakt = true;
      }
      if (geraakt) o.instanceMatrix.needsUpdate = true;
    });
  }

  werkBij(dt, camera) {
    this.tijd += dt;
    this.wachtrij = this.wachtrij.filter(w => {
      if (w.na > this.tijd) return true;
      if (w.m.bom) this.lanceerBom(w);
      else this.lanceer(w);
      return false;
    });
    this.toestellen = this.toestellen.filter(v => {
      v.t += dt;
      v.toestel.position.addScaledVector(v.koers, v.snelheid * dt);
      if (v.t < 10) return true;
      this.ruimGroep(v.toestel);
      return false;
    });
    this.granaten = this.granaten.filter(g => {
      g.t += dt / g.m.vlucht;
      g.baan.getPoint(Math.min(1, g.t), g.mesh.position);
      if (g.m.bom) {
        const richting = g.baan.getTangent(Math.min(1, g.t));
        g.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), richting);
      } else this.vuur.voeg({ p: g.mesh.position.clone(), v: new THREE.Vector3(), grond: -1e4, duur: 0.22, van: 0.45, tot: 0.1, dekking: 0.7, kleur: new THREE.Color(3, 1.4, 0.4), in: 0.001 });
      const geraakt = g.t >= 1;
      if (geraakt) this.inslag(g);
      return !geraakt;
    });

    const nacht = this.viewer.licht.nacht ?? 0;
    this.gloed = Math.max(0, this.gloed - dt);
    let flits = 0;
    for (const l of this.lampen) {
      if (!l.piek) continue;
      l.t += dt;
      l.licht.intensity = l.piek * Math.exp(-l.t * 7) * (0.35 + 0.65 * nacht);
      flits = Math.max(flits, Math.exp(-l.t * 7));
      if (l.t > 1.2) { l.piek = 0; l.licht.intensity = 0; }
    }
    this.rook.uniforms.licht.value.setRGB(1, 0.98, 0.95).multiplyScalar(0.95 - 0.82 * nacht)
      .add(new THREE.Color(1.2, 0.55, 0.2).multiplyScalar(flits * (0.25 + nacht)));
    this.rook.werkBij(dt, camera);
    this.vuur.werkBij(dt, camera);

    this.ringen = this.ringen.filter(r => {
      r.t += dt;
      const f = r.t / r.duur;
      if (f >= 1) { this.ruim(r.mesh); return false; }
      r.mesh.scale.setScalar(1 + r.bereik * (1 - (1 - f) ** 2));
      // in het donker licht de drukgolf zelf niet op
      r.mesh.material.opacity = r.dekking * (1 - f) * (1 - 0.85 * nacht);
      return true;
    });

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    this.brokken.forEach((b, i) => {
      if (!b.rust) {
        b.v.y -= 9.81 * dt;
        b.p.addScaledVector(b.v, dt);
        b.r.x += dt * 6;
        b.r.z += dt * 4;
        const grond = this.velden.hoogteOp(b.p.x, b.p.z) + b.s * 0.3;
        if (b.p.y <= grond && b.v.y < 0) { b.p.y = grond; b.rust = true; }
      }
      this.puin.setMatrixAt(i, m.compose(b.p, q.setFromEuler(b.r), s.setScalar(b.s)));
    });
    this.puin.count = this.brokken.length;
    this.puin.instanceMatrix.needsUpdate = true;
    this.schok *= Math.exp(-dt * 5);
  }

  // verplaatsing van de camera door de drukgolf
  trilling() {
    if (this.schok < 0.01) return null;
    const a = this.schok * 0.9;
    return new THREE.Vector3(tussen(-a, a), tussen(-a, a), tussen(-a, a));
  }
}
