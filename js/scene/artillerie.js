// Artillerie en bommen als visuele simulatie in filmstijl.
import * as THREE from 'three';
import { Deeltjes } from './deeltjes.js';
import { Verwoesting } from './verwoesting.js';
import { isMobiel } from '../kwaliteit.js';

export const MUNITIE = {
  mortier: { naam: 'Mortier 81 mm', straal: 2.4, vuur: 4, aarde: 45, rook: 22, puin: 45, vlucht: 2.6, apex: 260, spreiding: 18 },
  houwitser: { naam: 'Houwitser 155 mm', straal: 5, vuur: 8.5, aarde: 90, rook: 42, puin: 110, vlucht: 2.2, apex: 130, spreiding: 35 },
  lucht: { naam: '155 mm luchtexplosie', straal: 4, vuur: 6, aarde: 0, rook: 30, puin: 0, vlucht: 2.2, apex: 130, spreiding: 35, lucht: 11 },
  mk82: { naam: 'Vliegtuigbom 250 kg', straal: 9, vuur: 17, aarde: 120, rook: 60, puin: 260, vlucht: 3, bom: 1 },
  mk83: { naam: 'Vliegtuigbom 450 kg', straal: 12, vuur: 23, aarde: 150, rook: 75, puin: 340, vlucht: 3.2, bom: 1.25 },
  mk84: { naam: 'Vliegtuigbom 900 kg', straal: 16, vuur: 32, aarde: 190, rook: 95, puin: 460, vlucht: 3.4, bom: 1.6 },
  rook: { naam: 'Rookgranaat', straal: 0, vuur: 0, aarde: 0, rook: 90, puin: 0, vlucht: 2.6, apex: 180, spreiding: 30, scherm: true }
};

const tussen = (a, b) => a + Math.random() * (b - a);

const WIND = new THREE.Vector3(1.6, 0, 0.7);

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
    this.zwak = isMobiel();
    this.dicht = this.zwak ? 0.65 : 1; // deeltjesbudget
    this.rook = new Deeltjes(this.zwak ? 3200 : 5500, WIND);
    this.groep.add(this.rook.mesh);
    this.geluid = new Geluid();
    this.verwoesting = new Verwoesting(viewer, this.groep, this.zwak);
    // vaste lampen, zodat de shaders niet opnieuw vertaald hoeven te worden
    const lamp = () => {
      const l = new THREE.PointLight('#ff9a40', 0, 220, 2);
      viewer.scene.add(l);
      return l;
    };
    this.lampen = [0, 1, 2].map(() => ({ licht: lamp(), piek: 0, t: 0 }));
    this.vuurLampen = [lamp(), lamp()];

    const puinMat = new THREE.MeshStandardMaterial({ color: '#3d3024', roughness: 1, flatShading: true });
    this.puin = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), puinMat, this.zwak ? 1200 : 2400);
    this.puin.frustumCulled = false;
    this.puin.castShadow = true;
    this.puin.count = 0;
    this.groep.add(this.puin);

    this.brokken = [];
    this.granaten = [];
    this.toestellen = [];
    this.wachtrij = [];
    this.ringen = [];
    this.schok = 0;
    this.gloed = 0;
    this.tijd = 0;
  }

  get schade() { return this.verwoesting.schade; }
  get kraters() { return this.verwoesting.kraters; }

  begin(velden, rasters) {
    this.wis();
    this.velden = velden;
    this.rasters = rasters;
    this.verwoesting.begin(velden);
  }

  wis() {
    this.rook.wis();
    for (const g of this.granaten) this.ruim(g.mesh);
    for (const r of this.ringen) this.ruim(r.mesh);
    for (const v of this.toestellen) this.ruimGroep(v.toestel);
    this.granaten = [];
    this.toestellen = [];
    this.wachtrij = [];
    this.ringen = [];
    this.brokken = [];
    this.puin.count = 0;
    for (const l of this.lampen) { l.licht.intensity = 0; l.piek = 0; }
    for (const l of this.vuurLampen) l.intensity = 0;
    this.verwoesting.wis();
  }

  ruim(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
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

  flits(plek, sterkte, bereik) {
    const lamp = this.lampen.reduce((a, b) => (a.licht.intensity <= b.licht.intensity ? a : b));
    lamp.licht.position.copy(plek);
    lamp.licht.distance = bereik;
    lamp.piek = sterkte;
    lamp.t = 0;
    this.gloed = 0.8;
  }

  inslag({ doel, m, mesh }) {
    const plek = mesh.position.clone();
    this.ruim(mesh);
    const { y: vlak, water } = this.oppervlak(plek.x, plek.z);
    // een bom slaat door daken heen
    if (m.bom) plek.y = vlak;
    const grond = m.lucht ? vlak : plek.y;
    const opDak = !m.lucht && !water && plek.y > vlak + 1.5;
    const R = m.straal, q = this.dicht;
    const afstand = this.viewer.camera.position.distanceTo(plek);
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const k = (hex, f = 1) => new THREE.Color(hex).multiplyScalar(f);
    const n = a => Math.round(a * q);
    this.geluid.knal(m.bom ? afstand * 0.4 : afstand, R > 3);
    this.bijInslag?.(plek, m);

    if (m.scherm) {
      for (let i = 0; i < n(m.rook); i++) {
        this.rook.voeg({
          t: -i * 0.09, p: plek.clone().add(v(tussen(-1, 1), 0.5, tussen(-1, 1))), grond,
          v: v(tussen(-2.5, 2.5), tussen(0.6, 2.8), tussen(-2.5, 2.5)), rem: 0.45, wind: 0.75, in: 0.5,
          duur: tussen(22, 34), van: 1, tot: tussen(8, 13), dekking: 0.85, kleur: k('#e8e8e4')
        });
      }
      return;
    }

    this.flits(plek.clone().add(v(0, 3 + (m.bom ? R : 0), 0)), R * R * 1100, Math.max(220, R * 45));
    this.schok = Math.max(this.schok, Math.min(m.bom ? 2.8 : 1.1, R * R * 2.4 / (afstand + 20)));

    // witte flits
    this.rook.voeg({ p: plek.clone().add(v(0, R * 0.3, 0)), v: v(0, 0, 0), grond: grond - 3, duur: 0.14, van: R, tot: R * 3, dekking: 0.55, kleur: k('#ffe8b0'), hitte: water ? 0.5 : 2.4, koel: 1, in: 0.01 });

    if (!water) {
      // vuurbal: snel uitzettend, koelt af tot zwarte rook
      for (let i = 0; i < n(24 + R * 2); i++) {
        const richting = v(tussen(-1, 1), tussen(-0.15, 1.2), tussen(-1, 1)).normalize();
        this.rook.voeg({
          p: plek.clone().addScaledVector(richting, R * 0.25).add(v(0, R * 0.15, 0)), grond: grond - 1,
          v: richting.multiplyScalar(R * tussen(1.2, 4.2)), rem: 3.4, wind: 0.5, duur: tussen(1.8, 4.2),
          van: m.vuur * 0.16, tot: m.vuur * tussen(0.3, 0.62), dekking: 0.96, in: 0.02,
          kleur: k('#1d1713'), kleur2: k('#4a423b'), hitte: tussen(0.9, 1.45), koel: tussen(1, 2.4)
        });
      }
      // vonken en gloeiende scherven
      for (let i = 0; i < n(50 + R * 4); i++) {
        this.rook.voeg({
          p: plek.clone().add(v(0, 0.5, 0)), grond: grond - 1, v: v(tussen(-1, 1), tussen(0.1, 1.5), tussen(-1, 1)).multiplyScalar(R * tussen(4, 8)),
          rem: 1.3, zwaarte: 14, duur: tussen(0.5, 1.8), van: tussen(0.2, 0.4), tot: 0.08, dekking: 0.9, kleur: k('#000000'), hitte: 1.8, koel: 0.5, in: 0.01
        });
      }
      // brandende brokken die een rookspoor trekken
      if (!m.lucht) {
        for (let i = 0; i < n(3 + R * 0.7); i++) {
          this.brokken.push({
            p: plek.clone().add(v(0, 1, 0)), v: v(tussen(-1, 1) * R * 3.5, tussen(2.5, 5) * R ** 0.85, tussen(-1, 1) * R * 3.5),
            r: new THREE.Euler(), s: tussen(0.15, 0.45), rust: false, vurig: tussen(1.2, 3), spoor: 0
          });
        }
      }
    }

    // fontein van aarde of water
    const hoog = m.lucht ? 0 : n(m.aarde);
    for (let i = 0; i < hoog; i++) {
      const uit = tussen(0, 1.1), h = tussen(0, 6.283);
      this.rook.voeg({
        t: -tussen(0, 0.12), p: plek.clone().add(v(tussen(-0.4, 0.4) * R, 0.2, tussen(-0.4, 0.4) * R)), grond,
        v: v(Math.cos(h) * uit * R * 1.7, tussen(1.2, water ? 6.5 : 5) * R ** 0.92, Math.sin(h) * uit * R * 1.7),
        rem: 0.9, zwaarte: 15, duur: tussen(1.6, 3.8), van: R * 0.16, tot: R * tussen(0.45, 1), dekking: 0.97,
        kleur: k(water ? '#e8f2f6' : opDak ? '#7d6252' : ['#2e2115', '#4a3622', '#211810'][i % 3])
      });
    }
    // stofgolf over de grond
    if (!m.lucht && !water) {
      const ring = n(34 + R);
      for (let i = 0; i < ring; i++) {
        const h = i / ring * 6.283 + tussen(-0.1, 0.1);
        this.rook.voeg({
          p: v(plek.x, grond + 0.8, plek.z), grond, v: v(Math.cos(h), tussen(0.02, 0.16), Math.sin(h)).multiplyScalar(R * tussen(3.5, 6)),
          rem: 2.3, wind: 0.4, duur: tussen(3.5, 8), van: R * 0.28, tot: R * tussen(0.8, 1.35), dekking: 0.7, kleur: k('#8a755a'), kleur2: k('#a39886')
        });
      }
    }
    // rook die blijft hangen
    for (let i = 0; i < n(water ? 10 : m.bom ? m.rook / 2 : m.rook); i++) {
      this.rook.voeg({
        t: -tussen(0.15, 1.6), p: plek.clone().add(v(tussen(-0.6, 0.6) * R, tussen(0, 1) * R, tussen(-0.6, 0.6) * R)), grond: grond - (m.lucht ? 3 : 0),
        v: v(tussen(-0.5, 0.5) * R, tussen(0.15, m.bom ? 0.55 : 1.3) * R, tussen(-0.5, 0.5) * R), rem: 0.9, wind: 0.8, in: 0.5,
        duur: tussen(9, 20), van: R * 0.35, tot: R * tussen(0.9, 1.6), dekking: water ? 0.3 : m.bom ? 0.55 : 0.7,
        kleur: k(water ? '#d8e2e6' : '#241d18'), kleur2: k(water ? '#e8eef0' : '#716a62'),
        hitte: water || i % 3 ? 0 : 0.75, koel: 1.6
      });
    }
    if (m.bom) this.paddenstoel(plek, grond, R, water);
    this.ring(v(plek.x, grond + (water ? 0.25 : 1), plek.z), R * (m.bom ? 16 : 9), m.bom ? 1.1 : 0.55);
    if (m.bom && !water) this.koepel(v(plek.x, grond, plek.z), R * 11);

    const w = this.verwoesting;
    if (m.lucht) {
      w.bomen(plek.x, plek.z, R * 0.8, R * 2.6, 0.15);
      w.gebouwen(plek.clone().setY(grond), 0, R * 2.2, 0);
      return;
    }
    if (water) return;
    this.strooiPuin(plek, m, opDak);
    w.gebouwen(plek, m.bom ? R * 2.1 : R > 3 ? R * 1.1 : 0.5, m.bom ? R * 3.6 : R * 2.4, m.bom ? 0.3 : 0.5);
    if (!opDak) {
      w.krater(plek.x, plek.z, R);
      if (R > 3) w.brand(plek.x, this.velden.hoogteOp(plek.x, plek.z) + 0.3, plek.z, Math.min(1, R / 9), true, 45);
    }
    w.bomen(plek.x, plek.z, R * (m.bom ? 1.9 : 1.3), R * (m.bom ? 4.5 : 3.2), 0.2);
  }

  // grote vuurkolom die omhoog rolt en uitwaaiert
  paddenstoel(plek, grond, R, water) {
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const k = (hex, f = 1) => new THREE.Color(hex).multiplyScalar(f);
    const rem = 0.62;
    // hoed: een rollende ring die hoog boven de inslag uitwaaiert
    for (let i = 0; i < R * 6; i++) {
      const h = tussen(0, 6.283), uit = Math.sqrt(Math.random());
      if (i % 2 && this.zwak) continue;
      const p = plek.clone().add(v(Math.cos(h) * R * 0.3, R * 0.4, Math.sin(h) * R * 0.3));
      const vaart = v(Math.cos(h) * uit * R * 1.35, (tussen(2.2, 2.5) + 0.45 * Math.sqrt(1 - uit * uit) * Math.random()) * R, Math.sin(h) * uit * R * 1.35);
      this.rook.voeg({
        t: -tussen(0, 0.35), p, v: vaart, grond: grond - 2, rem, wind: 1, in: 0.15, duur: tussen(18, 38),
        van: R * 0.24, tot: R * tussen(0.55, 1.05), dekking: water ? 0.4 : 0.93,
        kleur: k(water ? '#dfe9ee' : '#2e1f15'), kleur2: k(water ? '#e8eef0' : '#6d665f'),
        hitte: water ? 0 : tussen(0.7, 1.35), koel: tussen(0.55, 1.3)
      });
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

  ring(plek, bereik, duur) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#d9d2c4', transparent: true, depthWrite: false }));
    mesh.position.copy(plek);
    this.groep.add(mesh);
    this.ringen.push({ mesh, bereik, t: 0, duur, dekking: 0.35 });
  }

  strooiPuin(plek, m, opDak) {
    for (let i = 0; i < Math.round(m.puin * this.dicht); i++) {
      this.brokken.push({
        p: plek.clone().add(new THREE.Vector3(0, 0.4, 0)),
        v: new THREE.Vector3(tussen(-1, 1) * m.straal * 3.4, tussen(1, 4.5) * m.straal ** 0.9, tussen(-1, 1) * m.straal * 3.4),
        r: new THREE.Euler(tussen(0, 6), tussen(0, 6), tussen(0, 6)),
        s: tussen(0.07, opDak ? 0.45 : 0.32) * (m.straal > 3 ? 1.3 : 1),
        rust: false
      });
    }
    const max = this.puin.instanceMatrix.count;
    if (this.brokken.length > max) this.brokken.splice(0, this.brokken.length - max);
  }

  // vlammen en rookzuilen die blijven doorgaan
  stook(dt) {
    const w = this.verwoesting;
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    w.branden = w.branden.filter(b => {
      b.leeftijd += dt;
      if (b.leeftijd > b.duur) return false;
      const s = b.kracht;
      b.klok += dt;
      b.rookKlok += dt;
      if (!b.rookAlleen && b.klok > (this.zwak ? 0.13 : 0.08)) {
        b.klok = 0;
        this.rook.voeg({
          p: b.p.clone().add(v(tussen(-1.2, 1.2) * s, tussen(-0.2, 0.5) * s, tussen(-1.2, 1.2) * s)), grond: b.p.y - 2 * s,
          v: v(tussen(-0.3, 0.3), tussen(1.8, 3.8) * s, tussen(-0.3, 0.3)), wind: 0.5, duur: tussen(0.6, 1.2),
          van: s * 0.9, tot: s * tussen(0.5, 1.6), dekking: 0.75, kleur: new THREE.Color('#1a130e'), hitte: tussen(0.75, 1.1), koel: 0.9, in: 0.12
        });
      }
      if (b.rookKlok > (this.zwak ? 0.6 : 0.4)) {
        b.rookKlok = 0;
        this.rook.voeg({
          p: b.p.clone().add(v(tussen(-0.3, 0.3) * s, 2.6 * s, tussen(-0.3, 0.3) * s)), grond: b.p.y - 3,
          v: v(tussen(-0.3, 0.3), tussen(4.5, 6.5) * Math.sqrt(s), tussen(-0.3, 0.3)), rem: 0.1, wind: 1, in: 1.5,
          duur: tussen(8, 12), van: s * 0.6, tot: s * tussen(2.5, 4), dekking: b.rookAlleen ? 0.25 : 0.5,
          kleur: new THREE.Color(b.rookAlleen ? '#77706a' : '#14100d'), kleur2: new THREE.Color(b.rookAlleen ? '#a8a29c' : '#5c5650'),
          hitte: b.rookAlleen ? 0 : 0.45, koel: 2.5
        });
      }
      return true;
    });
    // de twee dichtstbijzijnde branden geven echt licht
    const nacht = this.viewer.licht.nacht ?? 0;
    const camera = this.viewer.camera.position;
    const vuren = w.branden.filter(b => !b.rookAlleen).sort((a, b) => a.p.distanceToSquared(camera) - b.p.distanceToSquared(camera));
    this.vuurLampen.forEach((l, i) => {
      const b = vuren[i];
      if (!b) { l.intensity = 0; return; }
      l.position.copy(b.p).y += 2;
      l.distance = 70;
      l.intensity = 220 * b.kracht * (0.12 + 0.88 * nacht) * (0.75 + 0.25 * Math.sin(this.tijd * 13 + i) * Math.sin(this.tijd * 7.3));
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
      } else this.rook.voeg({ p: g.mesh.position.clone(), v: new THREE.Vector3(), grond: -1e4, duur: 0.22, van: 0.6, tot: 0.15, dekking: 0.8, kleur: new THREE.Color(0, 0, 0), hitte: 1.4, koel: 1, in: 0.001 });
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
    this.stook(dt);
    this.verwoesting.werkTerreinBij();
    this.rook.uniforms.licht.value.setRGB(1, 0.98, 0.95).multiplyScalar(0.95 - 0.85 * nacht)
      .add(new THREE.Color(1.2, 0.55, 0.2).multiplyScalar(flits * (0.2 + nacht)));
    this.rook.werkBij(dt, camera);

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
      if (b.vurig > 0 && !b.rust) {
        b.vurig -= dt;
        b.spoor += dt;
        if (b.spoor > 0.04) {
          b.spoor = 0;
          this.rook.voeg({ p: b.p.clone(), v: new THREE.Vector3(), grond: -1e4, duur: tussen(1, 2.2), van: b.s * 1.1, tot: b.s * 5, dekking: 0.55,
            kleur: new THREE.Color('#2a211a'), kleur2: new THREE.Color('#7a736b'), hitte: 1, koel: 5, in: 0.02, wind: 0.6 });
        }
      }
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
