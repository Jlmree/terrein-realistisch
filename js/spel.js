// Artillerieduel: om de beurt tegen de computer op het gekozen kaartgebied.
// Een spel: de banen zijn vereenvoudigd (alleen zwaartekracht en wind).
import * as THREE from 'three';
import { MUNITIE } from './scene/artillerie.js';
import { ID } from './scene/klassen.js';

const G = 9.81;
const MAAT = 1.7; // kanonnen iets groter dan echt, anders zie je ze niet
const RAD = Math.PI / 180;
// fout = hoe ver de computer er eerst naast mikt (m), krimp = hoe snel dat beter wordt
const NIVEAUS = { makkelijk: { fout: 110, krimp: 0.86, min: 30, wind: 0.3, zicht: 0.75, tip: true }, gemiddeld: { fout: 80, krimp: 0.78, min: 15, wind: 0.6, zicht: 0.45, tip: true }, moeilijk: { fout: 50, krimp: 0.64, min: 6, wind: 1, zicht: 0.2 } };

const $ = id => document.getElementById(id);
const richtingVan = az => new THREE.Vector3(Math.sin(az * RAD), 0, -Math.cos(az * RAD));
const peiling = (van, naar) => (Math.atan2(naar.x - van.x, van.z - naar.z) / RAD + 360) % 360;
const vlak = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function maakKanon(kleur) {
  const groep = new THREE.Group();
  const verf = new THREE.MeshStandardMaterial({ color: kleur, roughness: 0.7, metalness: 0.3 });
  const zwart = new THREE.MeshStandardMaterial({ color: '#1c1d1b', roughness: 0.9 });
  const blok = (b, h, d, x, y, z, mat = verf) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b, h, d), mat);
    m.position.set(x, y, z);
    groep.add(m);
    return m;
  };
  // onderstel: -z is vooruit
  blok(2.2, 0.7, 2.6, 0, 1.1, 0);
  blok(0.3, 0.25, 4.2, -1.1, 0.35, 2.8).rotation.y = -0.28;
  blok(0.3, 0.25, 4.2, 1.1, 0.35, 2.8).rotation.y = 0.28;
  for (const x of [-1.45, 1.45]) {
    const wiel = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.5, 16), zwart);
    wiel.rotation.z = Math.PI / 2;
    wiel.position.set(x, 0.8, 0);
    groep.add(wiel);
  }
  blok(2.6, 1.3, 0.15, 0, 1.9, -0.6); // schild
  const loop = new THREE.Group();
  loop.position.set(0, 1.7, 0);
  const buis = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 6, 12), verf);
  buis.rotation.x = -Math.PI / 2;
  buis.position.z = -2.4;
  const rem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 12), zwart);
  rem.rotation.x = -Math.PI / 2;
  rem.position.z = -5.4;
  loop.add(buis, rem);
  groep.add(loop);
  groep.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return { groep, loop };
}

export class Spel {
  constructor(viewer) {
    this.viewer = viewer;
    this.actief = false;
    this.stap = dt => this.werkBij(dt);
  }

  // open, droge en vlakke plek zo dicht mogelijk bij (x, z)
  vrijePlek(x, z) {
    const { rasters, velden } = this.viewer;
    const h = velden.maat / 2 - 12;
    const goed = (px, pz) => {
      if (Math.abs(px) > h || Math.abs(pz) > h) return false;
      for (let dx = -5; dx <= 5; dx += 2.5) {
        for (let dz = -5; dz <= 5; dz += 2.5) {
          if (rasters.bebouwd(px + dx, pz + dz) || rasters.klasseOp(px + dx, pz + dz) === ID.water) return false;
        }
      }
      return Math.abs(velden.hoogteOp(px + 4, pz) - velden.hoogteOp(px - 4, pz)) < 3;
    };
    for (let r = 0; r < velden.maat / 2; r += 4) {
      for (let a = 0; a < 6.283; a += 4 / Math.max(r, 4)) {
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (goed(px, pz)) return new THREE.Vector3(px, velden.hoogteOp(px, pz), pz);
      }
    }
    return null;
  }

  // bomen rond het kanon weghalen
  maakVrij(plek, straal) {
    const m = new THREE.Matrix4();
    this.viewer.bomen?.traverse(o => {
      if (!o.isInstancedMesh) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        if (Math.hypot(m.elements[12] - plek.x, m.elements[14] - plek.z) < straal) o.setMatrixAt(i, m.makeScale(0, 0, 0));
      }
      o.instanceMatrix.needsUpdate = true;
    });
  }

  start(niveau) {
    this.stop();
    const { velden } = this.viewer;
    const a = velden.maat * 0.3;
    const hoek = Math.random() * 6.283;
    const eigen = this.vrijePlek(Math.cos(hoek) * a, Math.sin(hoek) * a);
    const vijand = this.vrijePlek(-Math.cos(hoek) * a, -Math.sin(hoek) * a);
    if (!eigen || !vijand || vlak(eigen, vijand) < velden.maat * 0.25) return false;

    this.niveau = NIVEAUS[niveau] ?? NIVEAUS.gemiddeld;
    this.groep = new THREE.Group();
    this.groep.name = 'Spel';
    this.viewer.scene.add(this.groep);
    const speler = (plek, kleur, merk, doel) => {
      const k = maakKanon(kleur);
      k.groep.position.copy(plek);
      k.groep.scale.setScalar(MAAT);
      const pijl = new THREE.Mesh(new THREE.ConeGeometry(2, 4, 4), new THREE.MeshBasicMaterial({ color: merk, fog: false }));
      pijl.rotation.x = Math.PI;
      pijl.position.copy(plek).y += 13;
      this.groep.add(k.groep, pijl);
      this.maakVrij(plek, 11);
      const az = peiling(plek, doel);
      k.groep.rotation.y = -az * RAD;
      return { ...k, pijl, plek, leven: 100, az };
    };
    this.ik = speler(eigen, '#4d5c34', new THREE.Color(0.1, 0.5, 2.5), vijand);
    this.ik.pijl.visible = false;
    this.hij = speler(vijand, '#7d6a48', new THREE.Color(2.5, 0.15, 0.1), eigen);

    this.punten = new THREE.InstancedMesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe14d', fog: false, depthTest: false, transparent: true, opacity: 0.9 }), 26);
    this.punten.renderOrder = 20;
    this.punten.frustumCulled = false;
    this.groep.add(this.punten);

    this.merk = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 0.1), fog: false }));
    this.merk.visible = false;
    this.groep.add(this.merk);
    this.vorig = '';

    this.actief = true;
    this.beurt = 'ik';
    this.ronde = 0;
    this.pogingen = 0;
    this.schot = null;
    this.wacht = 0;
    this.klok = 0;
    this.az = Math.round((this.ik.az + (Math.random() - 0.5) * 16 + 360) % 360);
    this.el = 45;
    this.lading = 50;
    this.midden = Math.round(this.ik.az);
    $('azRegel').min = this.midden - 45;
    $('azRegel').max = this.midden + 45;
    this.nieuweWind();
    this.meld(`Vijand op ongeveer ${Math.round(vlak(eigen, vijand) / 10) * 10} m, richting ${Math.round(this.ik.az / 10) * 10}°. Jij begint. De wind blijft het hele duel gelijk.`);
    this.viewer.bijTekenen.add(this.stap);
    this.kijkAchter(this.ik, this.hij.plek);
    this.toon();
    return true;
  }

  stop() {
    if (!this.actief) return;
    this.actief = false;
    this.viewer.bijTekenen.delete(this.stap);
    this.viewer.camera.clearViewOffset();
    this.groep.removeFromParent();
    this.groep.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
    if (this.schot) this.viewer.artillerie.ruim(this.schot.mesh);
    this.schot = null;
  }

  nieuweWind() {
    const sterkte = Math.random() * 3.2 * this.niveau.wind;
    const az = Math.random() * 360;
    this.wind = richtingVan(az).multiplyScalar(sterkte * this.viewer.velden.maat / 1200);
    this.windKracht = Math.round(sterkte * 3);
    this.windNaar = az;
  }

  kijkAchter(wie, doel) {
    const d = richtingVan(peiling(wie.plek, doel)), afstand = vlak(wie.plek, doel);
    // zo gekozen dat je eigen kanon onderin en de overkant bovenin beeld staat
    const terug = Math.max(40, afstand * 0.12);
    const pos = wie.plek.clone().addScaledVector(d, -terug);
    pos.y += terug * 0.55;
    this.naarBeeld = { pos, doel: wie.plek.clone().addScaledVector(d, terug * 0.8), t: 0 };
  }

  // --- baan --------------------------------------------------------------------
  mond(wie, az, el) {
    return wie.plek.clone().add(new THREE.Vector3(0, 1.7 * MAAT, 0)).addScaledVector(richtingVan(az), Math.cos(el * RAD) * 5.5 * MAAT)
      .add(new THREE.Vector3(0, Math.sin(el * RAD) * 5.5 * MAAT, 0));
  }

  snelheid(az, el, lading) {
    // lading loopt recht evenredig met het bereik (bij 45° tot ongeveer de hele kaart)
    const v = Math.sqrt(G * this.viewer.velden.maat * lading / 100);
    return richtingVan(az).multiplyScalar(v * Math.cos(el * RAD)).setY(v * Math.sin(el * RAD));
  }

  // hoogte van het obstakel op (x, z): grond, water of dak
  obstakel(x, z) {
    const { velden, rasters, data, artillerie } = this.viewer;
    let y = artillerie.oppervlak(x, z).y;
    if (rasters.bebouwd(x, z)) y += Math.max(0, velden.bemonster(data.dsm, x, z) - velden.bemonster(data.dtm, x, z));
    return y;
  }

  // één tijdstap; geeft true bij een inslag
  beweeg(p, v, dt) {
    v.x += this.wind.x * dt;
    v.z += this.wind.z * dt;
    v.y -= G * dt;
    p.addScaledVector(v, dt);
    const h = this.viewer.velden.maat / 2;
    if (Math.abs(p.x) > h || Math.abs(p.z) > h) return p.y < 0;
    return v.y < 40 && p.y <= this.obstakel(p.x, p.z);
  }

  inslagVan(wie, az, el, lading) {
    const p = this.mond(wie, az, el), v = this.snelheid(az, el, lading);
    for (let i = 0; i < 3000 && !this.beweeg(p, v, 0.04); i++);
    return p;
  }

  vuur() {
    if (!this.actief || this.schot || this.beurt !== 'ik' || this.wacht > 0) return;
    this.pogingen++;
    this.schiet(this.ik, this.az, this.el, this.lading);
  }

  schiet(wie, az, el, lading) {
    wie.groep.rotation.y = -az * RAD;
    wie.loop.rotation.x = el * RAD;
    const art = this.viewer.artillerie;
    const p = this.mond(wie, az, el), d = richtingVan(az);
    for (let i = 0; i < 14; i++) {
      art.rook.voeg({
        p: p.clone(), grond: wie.plek.y - 1, v: d.clone().multiplyScalar(3 + Math.random() * 14).add(new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6)),
        rem: 2.5, wind: 0.6, duur: 2 + Math.random() * 3, van: 0.8, tot: 3 + Math.random() * 3, dekking: 0.6,
        kleur: new THREE.Color('#9a948a'), hitte: i < 6 ? 1.4 : 0, koel: 7
      });
    }
    art.flits(p, 6000, 120);
    art.geluid.knal(this.viewer.camera.position.distanceTo(p), false);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.4, 0.8) }));
    mesh.position.copy(p);
    art.groep.add(mesh);
    this.schot = { wie, mesh, v: this.snelheid(az, el, lading), t: 0, spoor: 0 };
    this.punten.visible = false;
    this.toon();
  }

  // de computer zoekt een schot en mikt daarbij eerst met een fout
  computerSchot() {
    const n = this.niveau;
    const fout = Math.max(n.min, n.fout * n.krimp ** this.ronde++);
    const h = Math.random() * 6.283, r = fout * (0.45 + Math.random() * 0.75);
    const doel = this.ik.plek.clone().add(new THREE.Vector3(Math.cos(h) * r, 0, Math.sin(h) * r));
    let beste = null;
    for (const el of [45, 58, 70]) {
      const mik = doel.clone();
      for (let i = 0; i < 7; i++) {
        const lading = THREE.MathUtils.clamp(vlak(this.hij.plek, mik) / this.viewer.velden.maat * 100, 5, 100);
        const az = peiling(this.hij.plek, mik);
        const raak = this.inslagVan(this.hij, az, el, lading);
        const mis = vlak(raak, doel);
        if (!beste || mis < beste.mis) beste = { az, el, lading, mis };
        mik.add(doel.clone().sub(raak).setY(0).multiplyScalar(0.8));
      }
      // staat er iets in de weg, dan steiler proberen
      if (beste.mis < 8) break;
    }
    this.kijkAchter(this.hij, this.ik.plek);
    this.schiet(this.hij, beste.az, beste.el, beste.lading);
  }

  raak(plek, schutter) {
    const teksten = [];
    for (const [wie, naam] of [[this.hij, 'De vijand'], [this.ik, 'Jij']]) {
      const d = vlak(plek, wie.plek);
      const schade = d < 6 ? 65 : d < 32 ? Math.round(55 * (1 - (d - 6) / 26)) : 0;
      if (!schade || wie.leven <= 0) continue;
      wie.leven = Math.max(0, wie.leven - schade);
      teksten.push(`${naam} loopt ${schade} schade op!`);
      if (wie.leven <= 0) {
        wie.groep.traverse(o => o.material?.color?.multiplyScalar(0.2));
        wie.loop.rotation.x = -0.15;
        wie.groep.rotation.z = 0.25;
        wie.pijl.visible = false;
        this.viewer.artillerie.verwoesting.brand(wie.plek.x, wie.plek.y + 1.2, wie.plek.z, 1.3);
      }
    }
    if (schutter === this.ik) {
      // hoe zat je ernaast, gezien vanaf je eigen kanon?
      const lijn = this.hij.plek.clone().sub(this.ik.plek).setY(0);
      const afstand = lijn.length();
      lijn.normalize();
      const rel = plek.clone().sub(this.ik.plek).setY(0);
      const ver = Math.round(rel.dot(lijn) - afstand);
      const opzij = Math.round(rel.x * -lijn.z + rel.z * lijn.x);
      const delen = [];
      if (Math.abs(ver) > 3) delen.push(`${Math.abs(ver)} m te ${ver > 0 ? 'ver' : 'kort'}`);
      if (Math.abs(opzij) > 3) delen.push(`${Math.abs(opzij)} m ${opzij > 0 ? 'rechts' : 'links'}`);
      const uitslag = delen.length ? delen.join(', ') : 'raak';
      let tip = '';
      if (this.niveau.tip && delen.length) {
        // bij 45° is 1 lading precies 1% van de kaartbreedte
        const lading = Math.round(-ver / this.viewer.velden.maat * 100 / Math.max(0.5, Math.sin(2 * this.el * RAD)));
        const graden = Math.round(Math.atan2(opzij, afstand) / RAD);
        const advies = [];
        if (lading) advies.push(`lading ${lading > 0 ? '+' : '−'}${Math.abs(lading)}`);
        if (graden) advies.push(`richting ${Math.abs(graden)}° ${graden > 0 ? 'naar links (−)' : 'naar rechts (+)'}`);
        if (advies.length) tip = ` Tip: ${advies.join(', ')}.`;
      }
      this.vorig = `Jouw vorige schot: ${uitslag}.${tip}`;
      this.merk.position.set(plek.x, plek.y + 9, plek.z);
      this.merk.visible = true;
      teksten.unshift(delen.length ? `Je schot: ${uitslag}.${tip}` : 'Voltreffer!');
    } else if (!teksten.length) {
      teksten.push(`De vijand mist: ${Math.round(vlak(plek, this.ik.plek))} m naast je.`);
    }
    this.meld(teksten.join(' '));
  }

  meld(tekst) {
    $('spelBericht').textContent = tekst;
  }

  werkBij(dt) {
    const { camera, controls, artillerie } = this.viewer;
    this.klok += dt;
    // beeld iets omhoog schuiven, zodat het paneel niets belangrijks afdekt
    const doek = this.viewer.renderer.domElement;
    camera.setViewOffset(doek.clientWidth, doek.clientHeight, 0, $('spelPaneel').offsetHeight * 0.4, doek.clientWidth, doek.clientHeight);
    for (const w of [this.ik, this.hij]) w.pijl.position.y = w.plek.y + 13 + Math.sin(this.klok * 3) * 0.8;

    const s = this.schot;
    if (s) {
      s.t += dt;
      let geraakt = false;
      // op dubbele snelheid, zodat een beurt niet te lang duurt
      for (let i = 0; i < 5 && !geraakt; i++) geraakt = this.beweeg(s.mesh.position, s.v, dt * 0.4);
      s.spoor += dt;
      if (s.spoor > 0.03) {
        s.spoor = 0;
        artillerie.rook.voeg({ p: s.mesh.position.clone(), v: new THREE.Vector3(), grond: -1e4, duur: 0.9, van: 0.7, tot: 1.6, dekking: 0.45, kleur: new THREE.Color('#b9b4ac'), hitte: 0.9, koel: 6, in: 0.001 });
      }
      // camera volgt de granaat
      const richting = s.v.clone().setY(0).normalize();
      const volg = s.mesh.position.clone().addScaledVector(richting, -55);
      volg.y += 22;
      if (s.t > 0.35) {
        camera.position.lerp(volg, Math.min(1, dt * 3));
        controls.target.lerp(s.mesh.position, Math.min(1, dt * 6));
        this.naarBeeld = null;
      }
      if (geraakt) this.land(s);
    } else if (this.naarBeeld) {
      const b = this.naarBeeld;
      b.t += dt;
      camera.position.lerp(b.pos, Math.min(1, dt * 3));
      controls.target.lerp(b.doel, Math.min(1, dt * 3));
      if (b.t > 1.4) this.naarBeeld = null;
    }

    if (!s && this.wacht > 0) {
      this.wacht -= dt;
      if (this.wacht <= 0) this.volgendeBeurt();
    }
    this.tekenMikpunten();
    this.tekenWind();
  }

  land(s) {
    const art = this.viewer.artillerie;
    const plek = s.mesh.position.clone();
    this.schot = null;
    const h = this.viewer.velden.maat / 2;
    if (Math.abs(plek.x) > h || Math.abs(plek.z) > h) {
      art.ruim(s.mesh);
      this.meld(s.wie === this.ik ? 'Buiten de kaart! Minder lading of richt anders.' : 'De vijand schiet buiten de kaart.');
    } else {
      this.raak(plek, s.wie);
      art.inslag({ doel: plek.clone(), m: MUNITIE.houwitser, mesh: s.mesh });
      const terug = richtingVan(peiling(plek, s.wie.plek));
      this.naarBeeld = { pos: plek.clone().addScaledVector(terug, 75).add(new THREE.Vector3(0, 45, 0)), doel: plek.clone(), t: 0 };
      // kraters veranderen de grondhoogte
      for (const w of [this.ik, this.hij]) w.groep.position.y = w.plek.y = this.viewer.velden.hoogteOp(w.plek.x, w.plek.z);
    }
    this.wacht = 3.5;
    this.toon();
  }

  volgendeBeurt() {
    if (this.ik.leven <= 0 || this.hij.leven <= 0) {
      this.beurt = 'klaar';
      this.meld(this.hij.leven <= 0 && this.ik.leven > 0 ? `Gewonnen in ${this.pogingen} schoten! 🏆`
        : this.ik.leven <= 0 && this.hij.leven > 0 ? 'Je kanon is uitgeschakeld. Verloren.' : 'Allebei uitgeschakeld: gelijkspel.');
      this.toon();
      return;
    }
    if (this.beurt === 'ik') {
      this.beurt = 'hij';
      this.meld('De vijand richt…');
      this.toon();
      this.computerSchot();
    } else {
      this.beurt = 'ik';
      this.meld(`${$('spelBericht').textContent}${this.vorig ? `\n${this.vorig}` : ''}`);
      this.kijkAchter(this.ik, this.hij.plek);
      this.toon();
    }
  }

  zet(welke, waarde) {
    if (welke === 'az') this.az = (this.midden + THREE.MathUtils.clamp(this.verschil(waarde), -45, 45) + 360) % 360;
    if (welke === 'el') this.el = THREE.MathUtils.clamp(waarde, 20, 75);
    if (welke === 'lading') this.lading = THREE.MathUtils.clamp(waarde, 5, 100);
    this.ik.groep.rotation.y = -this.az * RAD;
    this.ik.loop.rotation.x = this.el * RAD;
    this.toon();
  }

  // hoek ten opzichte van het midden van de schuif (-180..180)
  verschil(az) {
    return ((az - this.midden) % 360 + 540) % 360 - 180;
  }

  // stippen op de grond onder het eerste deel van de baan; hoe makkelijker, hoe verder
  tekenMikpunten() {
    const zichtbaar = !this.schot && this.beurt === 'ik' && this.wacht <= 0;
    this.punten.visible = zichtbaar;
    if (!zichtbaar) return;
    const p = this.mond(this.ik, this.az, this.el), v = this.snelheid(this.az, this.el, this.lading);
    const m = new THREE.Matrix4();
    // geschatte vluchttijd op vlak terrein
    const stap = 2 * v.y / G * this.niveau.zicht / this.punten.count;
    let raak = false;
    for (let i = 0; i < this.punten.count; i++) {
      for (let k = 0; k < 6 && !raak; k++) raak = this.beweeg(p, v, stap / 6);
      this.punten.setMatrixAt(i, m.makeScale(1, 1, 1).multiplyScalar(1.7 - i / 30).setPosition(p.x, this.obstakel(p.x, p.z) + 1, p.z));
    }
    this.punten.instanceMatrix.needsUpdate = true;
  }

  // windpijl ten opzichte van wat je nu ziet
  tekenWind() {
    const e = this.viewer.camera.matrixWorld.elements;
    const kijk = Math.atan2(-e[8], e[10]) / RAD;
    $('windPijl').style.transform = `rotate(${this.windNaar - kijk}deg)`;
  }

  toon() {
    $('levenIk').value = this.ik.leven;
    $('levenHij').value = this.hij.leven;
    $('windKracht').textContent = this.windKracht;
    $('azTekst').textContent = `${Math.round(this.az)}°`;
    $('elTekst').textContent = `${Math.round(this.el)}°`;
    $('ladingTekst').textContent = Math.round(this.lading);
    $('azRegel').value = this.midden + this.verschil(Math.round(this.az));
    $('elRegel').value = this.el;
    $('ladingRegel').value = this.lading;
    $('vuurKnop').disabled = this.beurt !== 'ik' || !!this.schot || this.wacht > 0;
    $('vuurKnop').hidden = this.beurt === 'klaar';
  }
}
